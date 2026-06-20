const { Client } = require('ssh2');

const conn = new Client();
conn.on('ready', () => {
    console.log('✅ Connected to Hetzner server.');
    conn.exec('find /root -name "index.js" -path "*/voice*" 2>/dev/null; ls -la /root/ | head -20; pm2 list', (err, stream) => {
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
