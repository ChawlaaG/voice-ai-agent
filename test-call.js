const https = require('https');
require('dotenv').config();

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const from = '+442033195111';  // Your Twilio number
const to = '+917878039395';    // Manish's mobile
const webhookUrl = 'https://178-104-94-224.sslip.io/incoming-call';

const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');

const body = new URLSearchParams({
    Url: webhookUrl,
    To: to,
    From: from,
    Method: 'POST'
}).toString();

console.log(`📞 Initiating test call...`);
console.log(`   From: ${from}`);
console.log(`   To:   ${to}`);
console.log(`   Webhook: ${webhookUrl}\n`);

const req = https.request({
    hostname: 'api.twilio.com',
    path: `/2010-04-01/Accounts/${accountSid}/Calls.json`,
    method: 'POST',
    headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(body)
    }
}, (res) => {
    let data = '';
    res.on('data', (chunk) => data += chunk);
    res.on('end', () => {
        try {
            const parsed = JSON.parse(data);
            if (res.statusCode >= 200 && res.statusCode < 300) {
                console.log(`✅ Call initiated! SID: ${parsed.sid}`);
                console.log(`   Status: ${parsed.status}`);
                console.log(`\n🎧 Your phone should ring shortly. Test the latency improvement!`);
            } else {
                console.error(`❌ Twilio error (${res.statusCode}):`, parsed.message || data);
            }
        } catch (e) {
            console.error(`❌ Parse error:`, data);
        }
    });
});

req.on('error', (err) => console.error('❌ Request error:', err.message));
req.write(body);
req.end();
