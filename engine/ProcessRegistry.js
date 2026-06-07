// Numerak/engine/ProcessRegistry.js
// A central registry for mapping process names to their classes.

class ProcessRegistry {
    constructor() {
        this.registry = new Map();
    }

    register(name, processClass) {
        if (this.registry.has(name)) {
            if (this.registry.get(name) === processClass) return; // Silent bypass if already registered
            console.warn(`ProcessRegistry: Overwriting process '${name}'.`);
        }
        this.registry.set(name, processClass);
    }

    get(name) {
        if (!this.registry.has(name)) {
            throw new Error(`ProcessRegistry: Process '${name}' not found.`);
        }
        return this.registry.get(name);
    }
}

// Export a singleton instance
export const processRegistry = new ProcessRegistry();
