// Numerak/testing/Reporter.js
export class Reporter {
    constructor(testName) {
        this.testName = testName;
        this.logs = [];
        this.startTime = performance.now();
        this.hasFailed = false;
    }

    _addLog(type, message) {
        if (type === 'error' || type === 'warn') {
            this.hasFailed = true;
        }
        const timestamp = Math.round(performance.now() - this.startTime);
        this.logs.push({ type, timestamp_ms: timestamp, message });
    }

    log(message) { this._addLog('log', message); }
    pass(message) { this._addLog('success', message); }
    fail(message) { this._addLog('error', `FAIL: ${message}`); }
    warn(message) { this._addLog('warn', message); }
    error(message) { this._addLog('error', message); }

    digest() {
        const endTime = performance.now();
        const duration = Math.round(endTime - this.startTime);
        return {
            testName: this.testName,
            duration_ms: duration,
            status: this.hasFailed ? 'FAIL' : 'PASS',
            logs: this.logs
        };
    }
}
