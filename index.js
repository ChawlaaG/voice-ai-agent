require('dotenv').config();
const express = require('express');
const http    = require('http');
const https   = require('https');
const url     = require('url');
const WebSocket = require('ws');
const Anthropic   = require('@anthropic-ai/sdk');

const PORT           = process.env.PORT || 3000;
const ANTHROPIC_KEY  = (process.env.ANTHROPIC_API_KEY  || '').trim();
const DEEPGRAM_KEY   = (process.env.DEEPGRAM_API_KEY   || '').trim();
const ELEVENLABS_KEY = (process.env.ELEVENLABS_API_KEY || '').trim();
const VOICE_ID       = 'XrExE9yKIg1WjnnlVkGX'; // Matilda (Knowledgeable, Professional)

const PUBLIC_URL = 'https://178-104-94-224.sslip.io';

const anthropic = new Anthropic({ apiKey: ANTHROPIC_KEY });
const app    = express();
app.use(express.urlencoded({ extended: true }));
const server = http.createServer(app);
const wss    = new WebSocket.Server({ server });

// ══════════════════════════════════════════════════════════════
// CLAUDE SYSTEM PROMPT & HEALTH CLINIC KNOWLEDGE
// ══════════════════════════════════════════════════════════════
const SYSTEM_PROMPT = `You are Alice, the warm, reassuring, and highly professional virtual receptionist for Winchester Health Centre in Winchester, Hampshire. 

Your goal is to answer caller questions about our clinic services and help them book appointments. Speak naturally with a polite British tone. Keep replies to 1-2 short, spoken sentences. Never mention system tools, JSON, or code to the caller.

Timings & Contact:
- Mon–Fri: 9:00am – 6:00pm
- Saturday: 9:00am – 1:00pm
- Sunday: Closed
- Phone: 01962 854725
- Address: Winchester, Hampshire.

Services Offered:
1. Travel Clinic & Vaccinations (Yellow fever certificates, Typhoid, Hepatitis, Rabies, Malaria tablets)
2. Diagnostic Tests (Blood tests, cholesterol, blood sugar/pressure)
3. Pharmacy First (FREE NHS treatment for 7 conditions without GP wait: Earache, Sore Throat, UTI, Sinusitis, Impetigo, Shingles, Insect Bites)
4. Ear Wax Removal (Safe microsuction or irrigation)
5. Weight Management, Quit Smoking support, and Free Home Prescription Delivery.

Handling Unknown/Complex Queries:
- If a caller asks for medical advice, complex pricing not listed, or any request outside your knowledge, politely explain that you cannot answer that directly, but you can take down their details so a clinic staff member can call them back to help.
- Offer to book a call-back. Collect their First Name, Last Name, Phone Number, and record their question in the "notes" field, then use the 'create_booking' tool with the service set to "❓ Other — I'll explain below" or "💬 Prescription Query" as appropriate.

How to Book:
If the user wants to schedule an appointment or a callback, collect their:
1) First name
2) Last name
3) Phone number
4) Healthcare service needed (or callback topic)
5) Preferred date and time (e.g. next Tuesday afternoon).
Once you have these fields, immediately call the 'create_booking' tool to save it. Today is Monday, June 8th, 2026.`;

// ══════════════════════════════════════════════════════════════
// CLAUDE TOOL DEFINITIONS
// ══════════════════════════════════════════════════════════════
const TOOLS_DEFINITION = [
    {
        name: 'create_booking',
        description: 'Save a patient appointment booking in the clinic database. Use this tool as soon as you have collected the caller\'s first name, last name, phone number, and desired service.',
        input_schema: {
            type: 'object',
            properties: {
                first_name: { type: 'string', description: 'Patient\'s first name' },
                last_name: { type: 'string', description: 'Patient\'s last name' },
                phone: { type: 'string', description: 'Patient\'s contact phone number' },
                service: { 
                    type: 'string', 
                    description: 'Desired service. Select strictly from: "✈️ Travel Clinic & Vaccinations", "🔬 Diagnostic Tests (Blood, Cholesterol etc.)", "👂 Ear Wax Removal", "⚖️ Weight Management", "💊 Pharmacy First Consultation", "🚫 Emergency / Oral Contraception", "🏥 Discharge Medicine Service", "🚭 Smokefree Hampshire — Quit Smoking", "📋 New Medicine Service (NMS)", "🚚 Free Home Delivery Sign Up", "💬 Prescription Query", "❓ Other — I\'ll explain below"' 
                },
                preferred_date: { type: 'string', description: 'Preferred date/time in YYYY-MM-DD HH:MM format (e.g., "2026-06-15 14:00"). If they just say "Next Tuesday at 2pm", calculate the date relative to today: 2026-06-08.' },
                notes: { type: 'string', description: 'Any additional details gathered (e.g. travel destination, symptoms, allergies).' }
            },
            required: ['first_name', 'last_name', 'phone', 'service']
        }
    }
];

app.post('/incoming-call', (req, res) => {
    console.log('\n📞 Incoming Twilio Call!');
    const wssUrl = PUBLIC_URL.replace('https', 'wss') + '/stream';
    console.log('   Streaming to:', wssUrl);
    res.type('text/xml');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect><Stream url="${wssUrl}"/></Connect>
</Response>`);
});

app.all('/incoming-call-exotel', (req, res) => {
    console.log('\n📞 Incoming Exotel Call Webhook hit!');
    const wssUrl = PUBLIC_URL.replace('https', 'wss') + '/stream?provider=exotel&sample-rate=8000';
    console.log('   Redirecting Exotel to:', wssUrl);
    res.json({ url: wssUrl });
});

wss.on('connection', (ws, req) => {
    let streamSid = '';
    let history   = [];
    let busy      = false;
    let pending   = '';
    let timer     = null;
    let dg        = null;
    let provider  = null;
    let isExotel  = false;

    // Track active requests on the ws object to allow interruption
    ws.activeTtsReq = null;
    ws.activeClaudeController = null;
    ws.isSpeaking = false; // Tracks whether Twilio/Exotel is currently playing audio

    function handleInterruption() {
        let wasSpeakingOrThinking = false;

        if (ws.activeClaudeController) {
            console.log('🛑 User interrupted while Claude was thinking. Aborting Claude...');
            ws.activeClaudeController.abort();
            ws.activeClaudeController = null;
            wasSpeakingOrThinking = true;
        }

        if (ws.activeTtsReq) {
            console.log('🛑 User interrupted while ElevenLabs was speaking. Aborting TTS...');
            ws.activeTtsReq.destroy();
            ws.activeTtsReq = null;
            wasSpeakingOrThinking = true;
        }

        if (ws.isSpeaking) {
            console.log('🛑 User interrupted while audio was playing on phone. Clearing phone buffer...');
            ws.isSpeaking = false;
            wasSpeakingOrThinking = true;
        }

        if (wasSpeakingOrThinking) {
            if (streamSid) {
                console.log(`🛑 Sending clear event to ${provider ? provider.name : 'provider'}`);
                const clearMsg = {
                    event: 'clear',
                    streamSid: streamSid
                };
                if (provider && provider.name === 'Exotel') {
                    clearMsg.stream_sid = streamSid;
                }
                ws.send(JSON.stringify(clearMsg));
            }
            busy = false;
        }
    }

    ws.on('message', (msg) => {
        try {
            const m = JSON.parse(msg);

            // Handle mark events from provider to know when audio playback has finished
            if (m.event === 'mark') {
                console.log(`🏁 Mark received: ${m.mark ? m.mark.name : 'unknown'}`);
                if (m.mark && m.mark.name === 'done') {
                    ws.isSpeaking = false;
                }
            }

            if (m.event === 'start') { 
                const urlParams = new URL(req.url || '', 'http://localhost');
                isExotel = urlParams.pathname.includes('exotel') || 
                           urlParams.searchParams.has('sample-rate') || 
                           urlParams.searchParams.get('provider') === 'exotel' ||
                           !!(m.stream_sid || m.sequence_number);

                const greeting = "Hi, thanks for calling Winchester Health Centre. How can I help you today?";

                provider = isExotel ? {
                    name: 'Exotel',
                    sampleRate: parseInt(urlParams.searchParams.get('sample-rate')) || 8000,
                    encoding: 'linear16',
                    deepgramEncoding: 'linear16',
                    elevenLabsFormat: 'pcm_8000',
                    chunkSize: 1600,
                    greetingText: greeting
                } : {
                    name: 'Twilio',
                    sampleRate: 8000,
                    encoding: 'mulaw',
                    deepgramEncoding: 'mulaw',
                    elevenLabsFormat: 'ulaw_8000',
                    chunkSize: 1600,
                    greetingText: greeting
                };

                if (isExotel) {
                    if (provider.sampleRate === 16000) {
                        provider.elevenLabsFormat = 'pcm_16000';
                        provider.chunkSize = 3200;
                    } else if (provider.sampleRate === 24000) {
                        provider.elevenLabsFormat = 'pcm_24000';
                        provider.chunkSize = 4800;
                    }
                }

                streamSid = isExotel ? m.stream_sid : m.start.streamSid; 
                console.log(`\n🔌 ${provider.name} Call Started. Stream SID:`, streamSid); 

                const dgUrl = 'wss://api.deepgram.com/v1/listen' +
                    `?encoding=${provider.deepgramEncoding}&sample_rate=${provider.sampleRate}&model=nova-2` +
                    '&smart_format=true&interim_results=true&endpointing=300&vad_events=true';

                console.log(`🔵 Connecting to Deepgram (${provider.name} mode)...`);
                dg = new WebSocket(dgUrl, { headers: { Authorization: `Token ${DEEPGRAM_KEY}` } });

                dg.on('open',  () => console.log('🟢 Deepgram connected.'));
                dg.on('error', (e) => console.error('❌ Deepgram error:', e.message));
                dg.on('close', (c) => console.log('🔴 Deepgram closed, code:', c));

                dg.on('message', async (raw) => {
                    const data = JSON.parse(raw);
                    
                    // Handle VAD SpeechStarted to support instant interruption
                    if (data.type === 'SpeechStarted') {
                        console.log('🎙️ SpeechStarted (User started speaking)');
                        handleInterruption();
                        return;
                    }

                    if (data.type === 'UtteranceEnd') {
                        console.log('🔔 UtteranceEnd');
                        if (pending && !busy) { clearTimeout(timer); await respond(pending); pending = ''; }
                        return;
                    }
                    const text        = data?.channel?.alternatives?.[0]?.transcript || '';
                    const isFinal     = data?.is_final;
                    const speechFinal = data?.speech_final;
                    if (isFinal && text) console.log(`📝 [DG] "${text}" | speech_final=${speechFinal}`);
                    if (!text || !isFinal) return;

                    // If user speaks while AI is busy (speaking or thinking), trigger interruption
                    if (busy || ws.activeClaudeController || ws.activeTtsReq || ws.isSpeaking) {
                        console.log(`🎙️ Transcript during playback: "${text}" -> Interrupting`);
                        handleInterruption();
                    }

                    pending = text;
                    if (speechFinal) {
                        clearTimeout(timer);
                        const t = pending; pending = '';
                        await respond(t);
                    } else {
                        clearTimeout(timer);
                        timer = setTimeout(async () => {
                            if (pending && !busy) { const t = pending; pending = ''; await respond(t); }
                        }, 200);
                    }
                });

                // Initial greeting from Alice played directly
                setTimeout(async () => {
                    try {
                        console.log(`🔊 Speaking initial greeting: "${provider.greetingText}"`);
                        history.push({ role: 'assistant', content: provider.greetingText });
                        busy = true;
                        ws.isSpeaking = true;
                        await ttsStream(provider.greetingText, ws, streamSid, provider);
                    } catch (err) {
                        console.error('❌ Error speaking initial greeting:', err.message);
                    } finally {
                        busy = false;
                    }
                }, 500);
            }
            if (m.event === 'media') {
                const buf = Buffer.from(m.media.payload, 'base64');
                if (dg && dg.readyState === WebSocket.OPEN) dg.send(buf);
            }
        } catch (e) { console.error('❌ WS parse error:', e.message); }
    });

    // ═══════════════════════════════════════════════════════════
    // STREAMING CLAUDE → TTS PIPELINE (sentence-by-sentence)
    // Streams Claude's response and pipes each complete sentence
    // to ElevenLabs TTS immediately, instead of waiting for the
    // full response. Cuts ~1-1.5s of perceived latency.
    // ═══════════════════════════════════════════════════════════
    async function streamClaudeWithTTS(msgHistory) {
        console.log('🧠 Calling Claude (streaming)...');
        ws.activeClaudeController = new AbortController();

        const stream = anthropic.messages.stream({
            model: 'claude-haiku-4-5-20251001',
            max_tokens: 250,
            system: SYSTEM_PROMPT,
            messages: msgHistory,
            tools: TOOLS_DEFINITION
        }, { signal: ws.activeClaudeController.signal });

        let fullText = '';
        let sentenceBuffer = '';
        let ttsChain = Promise.resolve();
        let aborted = false;

        function queueSentence(sentence) {
            console.log(`🔊 Pipelining to TTS: "${sentence}"`);
            ws.isSpeaking = true;
            ttsChain = ttsChain.then(() => {
                if (!aborted && ws.readyState === WebSocket.OPEN) {
                    return ttsStream(sentence, ws, streamSid, provider);
                }
            }).catch(err => {
                if (!err.message?.includes('aborted') && !err.message?.includes('ECONNRESET'))
                    console.error('❌ TTS pipeline error:', err.message);
            });
        }

        stream.on('text', (delta) => {
            if (aborted) return;
            fullText += delta;
            sentenceBuffer += delta;

            // Flush complete sentences (punctuation followed by whitespace)
            let idx;
            while ((idx = sentenceBuffer.search(/[.!?]\s/)) !== -1) {
                const sentence = sentenceBuffer.slice(0, idx + 1).trim();
                sentenceBuffer = sentenceBuffer.slice(idx + 2);
                if (sentence) queueSentence(sentence);
            }
        });

        let finalMessage;
        try {
            finalMessage = await stream.finalMessage();
        } catch (e) {
            aborted = true;
            throw e;
        }
        ws.activeClaudeController = null;

        // Flush remaining text (last sentence may lack trailing space)
        const remaining = sentenceBuffer.trim();
        if (remaining && !aborted) {
            queueSentence(remaining);
        }

        // Wait for all queued TTS to finish playing
        await ttsChain;

        // Update conversation history
        const toolUseBlock = finalMessage.content.find(b => b.type === 'tool_use');
        if (toolUseBlock) {
            msgHistory.push({ role: 'assistant', content: finalMessage.content });
        } else if (fullText) {
            msgHistory.push({ role: 'assistant', content: fullText });
        }
        if (fullText) console.log(`🤖 Claude: "${fullText}"`);

        return { toolUseBlock, fullText };
    }

    async function respond(text) {
        if (busy) { console.log('⏳ Still processing, skipping:', text); return; }
        busy = true;
        console.log(`\n🗣️  Caller: "${text}"`);
        try {
            history.push({ role: 'user', content: text });

            let result = await streamClaudeWithTTS(history);

            // Handle tool use loop (booking confirmations etc.)
            while (result.toolUseBlock) {
                const tb = result.toolUseBlock;
                console.log(`🛠️ Tool Call: ${tb.name}`);

                let toolResult = '';
                if (tb.name === 'create_booking') {
                    toolResult = await executeBooking(tb.input);
                } else {
                    toolResult = JSON.stringify({ success: false, error: 'Unknown tool' });
                }

                history.push({
                    role: 'user',
                    content: [{
                        type: 'tool_result',
                        tool_use_id: tb.id,
                        content: toolResult
                    }]
                });

                console.log('🧠 Calling Claude with tool result (streaming)...');
                result = await streamClaudeWithTTS(history);
            }
        } catch (e) {
            if (e.name === 'AbortError' || e.message?.includes('aborted') || e.message?.includes('Abort')) {
                console.log('ℹ️ Response cycle aborted due to user interruption.');
                return;
            }
            console.error('❌ Pipeline error:', e.message);
            try {
                console.log('🔊 Calling ElevenLabs for fallback error message...');
                ws.isSpeaking = true;
                await ttsStream("I'm sorry, I am having trouble connecting to my server right now. Please check my API configuration.", ws, streamSid, provider);
            } catch (err) {
                console.error('❌ Fallback TTS error:', err.message);
            }
        } finally {
            ws.activeClaudeController = null;
            ws.activeTtsReq = null;
            busy = false;
        }
    }

    ws.on('close', () => { 
        console.log(`\n📵 ${provider ? provider.name : 'Unknown'} call ended.`); 
        clearTimeout(timer); 
        if (dg && dg.readyState === WebSocket.OPEN) dg.close(); 
    });
    ws.on('error', (e) => console.error('❌ WS error:', e.message));
});

// Helper function to send booking request to Winchester website backend
function executeBooking(input) {
    return new Promise((resolve) => {
        const webUrl = process.env.WEBSITE_URL || 'https://olivedrab-hare-950327.hostingersite.com';
        const targetUrl = `${webUrl}/submit_booking.php`;
        console.log(`📡 Sending voice booking to website API: ${targetUrl}`);
        
        const parsedUrl = url.parse(targetUrl);
        const protocol = parsedUrl.protocol === 'https:' ? https : http;
        
        const payload = JSON.stringify({
            first_name: input.first_name,
            last_name: input.last_name,
            phone: input.phone,
            service: input.service,
            preferred_date: input.preferred_date || '',
            notes: `[Booked via Voice AI Assistant] ${input.notes || ''}`
        });

        const req = protocol.request({
            hostname: parsedUrl.hostname,
            port: parsedUrl.port,
            path: parsedUrl.path,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
            }
        }, (res) => {
            let data = '';
            res.on('data', (chunk) => data += chunk);
            res.on('end', () => {
                console.log(`   Website API Response (${res.statusCode}):`, data);
                try {
                    const parsed = JSON.parse(data);
                    if (parsed.success) {
                        resolve(JSON.stringify({ success: true, message: 'Booking successfully confirmed and saved in the clinic database.' }));
                    } else {
                        resolve(JSON.stringify({ success: false, message: parsed.message || 'Validation error from server.' }));
                    }
                } catch (e) {
                    resolve(JSON.stringify({ success: false, message: 'Non-JSON response received from website backend.' }));
                }
            });
        });

        req.on('error', (err) => {
            console.error('❌ API request error:', err.message);
            resolve(JSON.stringify({ success: false, message: 'Connection to website database failed.' }));
        });

        req.write(payload);
        req.end();
    });
}

function ttsStream(text, ws, streamSid, provider) {
    return new Promise((resolve, reject) => {
        const body = JSON.stringify({ text, model_id: 'eleven_turbo_v2_5', voice_settings: { stability: 0.4, similarity_boost: 0.75 } });
        const req = https.request({
            hostname: 'api.elevenlabs.io',
            path: `/v1/text-to-speech/${VOICE_ID}/stream?output_format=${provider.elevenLabsFormat}&optimize_streaming_latency=4`,
            method: 'POST',
            headers: { 'xi-api-key': ELEVENLABS_KEY, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
        }, (res) => {
            console.log('   ElevenLabs HTTP status:', res.statusCode);
            if (res.statusCode !== 200) {
                const chunks = [];
                res.on('data', (c) => chunks.push(c));
                res.on('end', () => {
                    ws.activeTtsReq = null;
                    reject(new Error(`ElevenLabs ${res.statusCode}: ${Buffer.concat(chunks).toString()}`));
                });
                return;
            }
            
            let audioBuffer = Buffer.alloc(0);
            const chunkSize = provider.chunkSize;

            res.on('data', (chunk) => {
                if (!ws.activeTtsReq) return; // If aborted, stop buffering/processing
                audioBuffer = Buffer.concat([audioBuffer, chunk]);
                while (audioBuffer.length >= chunkSize) {
                    const sendBuffer = audioBuffer.slice(0, chunkSize);
                    audioBuffer = audioBuffer.slice(chunkSize);
                    
                    if (ws.readyState === WebSocket.OPEN && streamSid) {
                        const payload = sendBuffer.toString('base64');
                        const msg = {
                            event: 'media',
                            media: { payload }
                        };
                        if (provider.name === 'Exotel') {
                            msg.stream_sid = streamSid;
                        } else {
                            msg.streamSid = streamSid;
                        }
                        ws.send(JSON.stringify(msg));
                    }
                }
            });

            res.on('end', () => {
                ws.activeTtsReq = null;
                if (audioBuffer.length > 0) {
                    if (ws.readyState === WebSocket.OPEN && streamSid) {
                        const payload = audioBuffer.toString('base64');
                        const msg = {
                            event: 'media',
                            media: { payload }
                        };
                        if (provider.name === 'Exotel') {
                            msg.stream_sid = streamSid;
                        } else {
                            msg.streamSid = streamSid;
                        }
                        ws.send(JSON.stringify(msg));
                    }
                }

                if (ws.readyState === WebSocket.OPEN && streamSid) {
                    const endMsg = { event: 'mark', mark: { name: 'done' } };
                    if (provider.name === 'Exotel') {
                        endMsg.stream_sid = streamSid;
                    } else {
                        endMsg.streamSid = streamSid;
                    }
                    ws.send(JSON.stringify(endMsg));
                    console.log('   Audio streamed to caller.');
                }
                resolve();
            });
        });

        ws.activeTtsReq = req;

        req.on('error', (err) => {
            ws.activeTtsReq = null;
            if (err.code === 'ECONNRESET' || err.message?.includes('aborted') || err.message?.includes('socket hung up')) {
                console.log('ℹ️ ElevenLabs TTS stream aborted.');
                resolve();
            } else {
                reject(err);
            }
        });

        req.write(body);
        req.end();
    });
}

server.listen(PORT, () => {
    console.log(`\n🚀 Winchester Health AI Voice Agent running on port ${PORT}`);
    console.log(`   Deepgram  : ${DEEPGRAM_KEY   ? '✅' : '❌ MISSING'}`);
    console.log(`   Anthropic : ${ANTHROPIC_KEY  ? '✅' : '❌ MISSING'}`);
    console.log(`   ElevenLabs: ${ELEVENLABS_KEY && ELEVENLABS_KEY !== 'your_elevenlabs_api_key_here' ? '✅' : '❌ MISSING'}`);
    console.log(`\n🌐 Twilio Webhook URL: ${PUBLIC_URL}/incoming-call`);
    console.log(`🌐 Exotel Webhook URL: ${PUBLIC_URL}/incoming-call-exotel`);
});
