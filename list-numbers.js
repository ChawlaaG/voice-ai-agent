const https = require('https');
require('dotenv').config();

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');

function request(options) {
    return new Promise((resolve, reject) => {
        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', (chunk) => data += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    reject(new Error(`API Error ${res.statusCode}: ${data}`));
                }
            });
        });
        req.on('error', reject);
        req.end();
    });
}

async function run() {
    try {
        console.log("Fetching phone numbers in this Twilio account...");
        const res = await request({
            hostname: 'api.twilio.com',
            path: `/2010-04-01/Accounts/${accountSid}/IncomingPhoneNumbers.json`,
            method: 'GET',
            headers: { 'Authorization': `Basic ${auth}` }
        });

        if (!res.incoming_phone_numbers || res.incoming_phone_numbers.length === 0) {
            console.log("No numbers found on this account. Complete response:", res);
            return;
        }

        console.log("\nFound numbers:");
        res.incoming_phone_numbers.forEach(num => {
            console.log(`- Number: ${num.phone_number} | Friendly Name: ${num.friendly_name} | SID: ${num.sid} | Voice URL: ${num.voice_url}`);
        });
    } catch (e) {
        console.error("Error:", e.message);
    }
}

run();
