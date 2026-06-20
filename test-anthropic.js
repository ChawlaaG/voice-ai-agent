const Anthropic = require('@anthropic-ai/sdk');
require('dotenv').config();

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function test() {
    try {
        console.log("Checking API key:", process.env.ANTHROPIC_API_KEY ? "Present" : "Missing");
        console.log("Sending a test prompt to Claude...");
        const response = await anthropic.messages.create({
            model: 'claude-haiku-4-5-20251001',
            max_tokens: 10,
            messages: [{ role: 'user', content: 'Hello, Claude! Please reply with "API connection successful."' }]
        });
        console.log("\n✅ Success! Response from Claude:");
        console.log(response.content[0].text);
    } catch (e) {
        console.error("\n❌ Error calling Anthropic API:", e.message);
        if (e.status) console.error("HTTP Status Code:", e.status);
    }
}

test();

