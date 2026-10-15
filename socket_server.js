const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

const wss = new WebSocket.Server({ noServer: true });

let activeSocket = null;
let waitingRequest = null;

wss.on('connection', ws => {
    console.log('Web app connected.');
    activeSocket = ws;

    if (waitingRequest) {
        console.log('Found waiting request, sending code to web app.');
        const { code } = waitingRequest;
        activeSocket.send(JSON.stringify({ type: 'execute', payload: code }));
        // CORRECTED: Do NOT set waitingRequest to null here. This is the race condition.
    }

    ws.on('message', message => {
        try {
            const data = JSON.parse(message);
            if (data.type === 'log' && waitingRequest) {
                console.log("[WEB_APP]", data.payload);
                waitingRequest.res.write(data.payload + '\n');
            } else if (data.type === 'eot' && waitingRequest) {
                console.log('Execution finished, closing curl connection.');
                waitingRequest.res.end('\n--- End of Transmission ---\n');
                // CORRECTED: Only nullify the request after the job is fully complete.
                waitingRequest = null;
            }
        } catch (e) {
            console.error("Error processing message from client:", e);
        }
    });

    ws.on('close', () => {
        console.log('Web app disconnected.');
        activeSocket = null;
        if (waitingRequest) {
            if (!waitingRequest.res.headersSent) {
                waitingRequest.res.writeHead(503, { 'Content-Type': 'text/plain' });
            }
            waitingRequest.res.end('\nError: Web app disconnected during execution.\n');
            waitingRequest = null;
        }
    });
});

const server = http.createServer((req, res) => {
    if (req.url === '/run' && req.method === 'POST') {
        if (waitingRequest) {
            res.writeHead(429, { 'Content-Type': 'text/plain' });
            res.end('Server is busy with another request.');
            return;
        }

        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', () => {
            console.log('Received curl request.');
            let code = body;
            try {
                const decoded = Buffer.from(body, 'base64').toString('utf8');
                if (decoded.includes('async') || decoded.includes('runtime')) {
                    code = decoded;
                }
            } catch (e) {}
            
            waitingRequest = { code, res };
            res.writeHead(200, { 'Content-Type': 'text/plain', 'Transfer-Encoding': 'chunked' });

            if (activeSocket) {
                console.log('Web app connected, sending code.');
                activeSocket.send(JSON.stringify({ type: 'execute', payload: code.trim() }));
            } else {
                console.log('Web app not connected, waiting for connection.');
                res.write('Waiting for web app to connect...\n');
            }
        });
    } else if (req.method === 'GET') {
        const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
        let filePath = '.' + parsedUrl.pathname;
        if (filePath === './') {
            filePath = './automated_shader_test.html';
        }
        
        const extname = String(path.extname(filePath)).toLowerCase();
        const mimeTypes = {
            '.html': 'text/html',
            '.js': 'text/javascript',
            '.css': 'text/css',
            '.json': 'application/json',
            '.png': 'image/png',
            '.jpg': 'image/jpg',
            '.wgsl': 'text/plain',
            '.md': 'text/markdown',
            '.txt': 'text/plain'
        };
        
        const contentType = mimeTypes[extname] || 'application/octet-stream';
        
        fs.readFile(filePath, (error, content) => {
            if (error) {
                if(error.code == 'ENOENT') {
                    res.writeHead(404, { 'Content-Type': 'text/plain' });
                    res.end('404 Not Found', 'utf-8');
                } else {
                    res.writeHead(500);
                    res.end('Sorry, check with the site admin for error: '+error.code+' ..\n');
                }
            } else {
                res.writeHead(200, { 
                    'Content-Type': contentType,
                    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
                    'Pragma': 'no-cache',
                    'Expires': '0',
                    'Surrogate-Control': 'no-store'
                });
                res.end(content, 'utf-8');
            }
        });
    } else {
        res.writeHead(404);
        res.end();
    }
});

server.on('upgrade', (request, socket, head) => {
    wss.handleUpgrade(request, socket, head, ws => {
        wss.emit('connection', ws, request);
    });
});

const PORT = 8080;
server.listen(PORT, () => {
    console.log(`Server listening on http://localhost:${PORT}`);
});
