// Numerak/tests/engine_v2/debug_context.test.js

(async () => {
    console.log("Debug Context Test harness started.");

    // This test does not wait for runtimeReady. It checks the global
    // scope immediately to diagnose context isolation issues.

    const magic_string = window.DEBUG_MAGIC_STRING;

    console.log(`Found magic string: "${magic_string}"`);

    if (magic_string === "It works!") {
        console.log(`--- CONTEXT TEST PASSED ---`);
        console.log(`The test script can see global variables set by app.js.`);
    } else {
        console.error(`--- CONTEXT TEST FAILED ---`);
        console.error(`Expected to find window.DEBUG_MAGIC_STRING = "It works!", but found: "${magic_string}"`);
        throw new Error("Test context is isolated from the main application context.");
    }

})();
