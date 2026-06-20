const { Client } = require('ssh2');

const conn = new Client();
conn.on('ready', () => {
    console.log('✅ Connected.');
    conn.exec('cd /root/ai-voice-agent && cat node_modules/@anthropic-ai/sdk/package.json | grep version | head -1 && node -e "const a = require(\'@anthropic-ai/sdk\'); const c = new a.default({apiKey:\'test\'}); console.log(\'Has stream:\', typeof c.messages.stream)"', (err, stream) => {
        if (err) { console.error('❌ Error:', err.message); conn.end(); return; }
        stream.on('close', () => conn.end());
        stream.on('data', (data) => process.stdout.write(data.toString()));
        stream.stderr.on('data', (data) => process.stderr.write(data.toString()));
    });
}).on('error', (err) => {
    console.error('❌ Connection error:', err.message);
}).connect({
    host: '178.104.94.224',
    port: 22,
    username: 'root',
    password: 'Manish0319'
});
