const repl = require('repl');
const http = require('http');

console.log("==================================================");
console.log(" Numerak GPU REPL Connected.");
console.log(" Type Javascript expressions to execute on WebGPU.");
console.log(" Example: compute(builder.add(123n, 456n))");
console.log("==================================================\n");

const replServer = repl.start({
  prompt: 'numerak> ',
  eval: (cmd, context, filename, callback) => {
    // If it's an empty command, just return
    if (cmd.trim() === '') {
        return callback(null, undefined);
    }

    // Auto-await the compute function if the user forgets
    let finalCmd = cmd;
    if (finalCmd.includes('compute(') && !finalCmd.includes('await compute(')) {
        finalCmd = finalCmd.replace(/compute\(/g, 'await compute(');
    }

    // Wrap the user's command in the Numerak execution context
    const script = `
        try {
            const { NumerakGraph, Numerak } = await import('./numerak.js?t=' + Date.now());
            const builder = new NumerakGraph();
            
            // Helper function to easily compute and log a TensorRef
            const compute = async (tensorRef) => {
                test.pass("Constants: " + Object.keys(builder.constants).map(k => k + ":" + builder.constants[k].toString()).join(", "));
                const results = await Numerak.compute(window.runtime, builder, {}, 1);
                
                class MWN_CPU {
                    constructor(v = 0n) { this.v = BigInt(v); }
                    toLimbs() { const l = new Uint32Array(8); for (let i = 0; i < 8; i++) l[i] = Number((this.v >> BigInt(i * 32)) & 0xFFFFFFFFn); return l; }
                    static fromLimbs(l) { let v = 0n; for (let i = 0; i < l.length; i++) v += BigInt(l[i]) << BigInt(i * 32); return new MWN_CPU(v); }
                    toHex() { return '0x' + this.v.toString(16).padStart(64, '0'); }
                }
                
                const gpuResultArray = results[0][tensorRef.id];
                const gpuValue = MWN_CPU.fromLimbs(gpuResultArray);
                
                test.pass("GPU Result: " + gpuValue.v.toString());
                return gpuValue.v.toString();
            };
            
            // Execute the command inside an async context
            await (async () => {
                ${finalCmd}
            })();
            
        } catch (e) {
            test.fail("REPL Exception: " + e.message);
        }
    `;
    
    const base64Script = Buffer.from(script).toString('base64');

    const options = {
      hostname: 'localhost',
      port: 8080,
      path: '/run',
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
        'Content-Length': Buffer.byteLength(base64Script)
      }
    };
    
    const req = http.request(options, res => {
      let data = '';
      res.on('data', chunk => {
          data += chunk.toString();
      });
      res.on('end', () => {
          // DEBUG
          if (data.includes('Error:') || data.includes('busy') || data.includes('Waiting')) {
              console.log("[SERVER MESSAGE]:", data.trim());
              return callback(null, undefined);
          }
          
          // The socket server returns the raw log stream. Let's filter out the JSON report for clean reading.
          const lines = data.split('\n');
          for (const line of lines) {
              if (line.includes('--- Final Report ---')) break;
              if (line.trim() !== '') {
                  console.log(line);
              }
          }
          callback(null); // Passing undefined prints 'undefined', passing null as second arg prints nothing!
      });
    });
    
    req.on('error', e => {
        console.error("Failed to connect to browser. Is the socket server running?");
        callback(null, undefined);
    });
    
    req.write(base64Script);
    req.end();
  }
});
