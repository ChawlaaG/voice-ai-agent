const https = require('https');
require('dotenv').config();

const ELEVENLABS_KEY = (process.env.ELEVENLABS_API_KEY || '').trim();

function getVoices() {
    return new Promise((resolve, reject) => {
        const req = https.request({
            hostname: 'api.elevenlabs.io',
            path: '/v1/voices',
            method: 'GET',
            headers: { 'xi-api-key': ELEVENLABS_KEY }
        }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    reject(e);
                }
            });
        });
        req.on('error', reject);
        req.end();
    });
}

async function run() {
    try {
        console.log("Fetching ElevenLabs voices...");
        const result = await getVoices();
        if (!result.voices) {
            console.log("No voices found or error:", result);
            return;
        }
        console.log("\nAvailable ElevenLabs Voices:");
        result.voices.forEach(v => {
            console.log(`- Name: ${v.name} | Voice ID: ${v.voice_id} | Category: ${v.category} | Preview: ${v.preview_url || 'N/A'}`);
        });
    } catch (e) {
        console.error("Error:", e.message);
    }
}

run();
