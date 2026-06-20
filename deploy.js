const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

const conn = new Client();
const localFile = path.join(__dirname, 'index.js');
const remoteFile = '/root/ai-voice-agent/index.js';

conn.on('ready', () => {
    console.log('✅ Connected to Hetzner server.');
    
    conn.sftp((err, sftp) => {
        if (err) { console.error('❌ SFTP error:', err.message); conn.end(); return; }
        
        console.log(`📤 Uploading ${path.basename(localFile)} → ${remoteFile}...`);
        const readStream = fs.createReadStream(localFile);
        const writeStream = sftp.createWriteStream(remoteFile);
        
        writeStream.on('close', () => {
            console.log('✅ File uploaded successfully.');
            
            console.log('🔄 Restarting pm2 voice-agent...');
            conn.exec('pm2 restart voice-agent && sleep 3 && pm2 logs voice-agent --lines 20 --nostream', (err, stream) => {
                if (err) { console.error('❌ Exec error:', err.message); conn.end(); return; }
                
                stream.on('close', (code) => {
                    console.log(`\n✅ Deploy complete! (exit code: ${code})`);
                    conn.end();
                });
                stream.on('data', (data) => process.stdout.write(data.toString()));
                stream.stderr.on('data', (data) => process.stderr.write(data.toString()));
            });
        });
        
        writeStream.on('error', (err) => {
            console.error('❌ Write error:', err.message);
            conn.end();
        });
        
        readStream.pipe(writeStream);
    });
}).on('error', (err) => {
    console.error('❌ Connection error:', err.message);
}).connect({
    host: '178.104.94.224',
    port: 22,
    username: 'root',
    password: 'Manish0319'
});
