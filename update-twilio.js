const https = require('https');
require('dotenv').config();

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const phoneNumber = '+442033195111';
const webhookUrl = 'https://178-104-94-224.sslip.io/incoming-call';

const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');

function request(options, body = null) {
    return new Promise((resolve, reject) => {
        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', (chunk) => data += chunk);
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(data);
                    if (res.statusCode >= 200 && res.statusCode < 300) {
                        resolve(parsed);
                    } else {
                        reject(new Error(`Twilio API ${res.statusCode}: ${parsed.message || data}`));
                    }
                } catch (e) {
                    reject(new Error(`Twilio API ${res.statusCode}: ${data}`));
                }
            });
        });
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
    });
}

async function run() {
    try {
        console.log(`Searching for Twilio SID for number ${phoneNumber}...`);
        const searchRes = await request({
            hostname: 'api.twilio.com',
            path: `/2010-04-01/Accounts/${accountSid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(phoneNumber)}`,
            method: 'GET',
            headers: { 'Authorization': `Basic ${auth}` }
        });

        const numberObj = searchRes.incoming_phone_numbers?.[0];
        if (!numberObj) {
            throw new Error(`Phone number ${phoneNumber} not found in this Twilio account.`);
        }

        const sid = numberObj.sid;
        console.log(`Found Phone Number SID: ${sid}`);

        console.log(`Updating voice webhook to: ${webhookUrl}`);
        const body = new URLSearchParams({
            VoiceUrl: webhookUrl,
            VoiceMethod: 'POST'
        }).toString();

        const updateRes = await request({
            hostname: 'api.twilio.com',
            path: `/2010-04-01/Accounts/${accountSid}/IncomingPhoneNumbers/${sid}.json`,
            method: 'POST',
            headers: {
                'Authorization': `Basic ${auth}`,
                'Content-Type': 'application/x-www-form-urlencoded',
                'Content-Length': Buffer.byteLength(body)
            }
        }, body);

        console.log(`\n✅ Success! Webhook updated successfully.`);
        console.log(`Current Voice Webhook URL: ${updateRes.voice_url}`);
    } catch (e) {
        console.error('❌ Error updating Twilio number:', e.message);
    }
}

run();
