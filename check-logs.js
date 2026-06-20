const { Client } = require('ssh2');

const conn = new Client();
conn.on('ready', () => {
  console.log('✅ Connected to Hetzner server. Fetching logs...\n');
  
  conn.exec('pm2 logs voice-agent --lines 60 --raw', (err, stream) => {
    if (err) {
      console.error('❌ Exec error:', err);
      conn.end();
      return;
    }
    
    stream.on('close', (code, signal) => {
      conn.end();
      process.exit(code);
    });
    
    stream.on('data', (data) => {
      process.stdout.write(data.toString());
    });
    
    stream.stderr.on('data', (data) => {
      process.stderr.write(data.toString());
    });
  });
}).on('error', (err) => {
  console.error('❌ Connection error:', err.message);
}).connect({
  host: '178.104.94.224',
  port: 22,
  username: 'root',
  password: 'Manish0319'
});
