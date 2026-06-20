const { Client } = require('ssh2');

const conn = new Client();
conn.on('ready', () => {
    console.log('✅ Connected.');
    // Clear old logs, restart, wait, then show fresh logs
    conn.exec('pm2 flush voice-agent && pm2 restart voice-agent && sleep 3 && pm2 logs voice-agent --lines 10 --nostream', (err, stream) => {
        if (err) { console.error('❌ Error:', err.message); conn.end(); return; }
        stream.on('close', () => {
            console.log('\n✅ Server restarted with clean logs. Ready for test call.');
            conn.end();
        });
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
