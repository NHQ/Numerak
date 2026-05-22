// Numerak/tests/engine_v2/ping.js (Elementary Test)

// This script's only job is to call the runtime.log function.
// The orchestrator (automated_shader_test.html) is responsible for sending EOT.
function startPingTest() {
    if (typeof runtime !== 'undefined' && runtime.log) {
        runtime.log('ping');
    } else {
        setTimeout(startPingTest, 50);
    }
}

startPingTest();