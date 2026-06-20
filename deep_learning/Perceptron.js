const { GoldenDorf } = require('../engine/GoldenDorf.js');
const { CalculusParser } = require('../engine/CalculusParser.js');

class GoldenPerceptron {
    constructor(initialWeightStr = "11", initialBiasStr = "3") {
        let wAST = CalculusParser.parseMatrix(initialWeightStr);
        let bAST = CalculusParser.parseMatrix(initialBiasStr);
        
        this.weights = new GoldenDorf([wAST]);
        this.bias = new GoldenDorf([bAST]);
    }

    /**
     * Algebraic Forward Pass: Y = (W * X) + B
     */
    forward(inputDorf) {
        let wx = this.weights.mul(inputDorf);
        return wx.add(this.bias);
    }

    /**
     * Geometric Forward Pass
     * Unrolls the output into a raw geometric waveform (X-axis steps).
     */
    geometricForward(inputDorf) {
        let outputDorf = this.forward(inputDorf);
        return outputDorf.toSteps();
    }

    /**
     * Exact Algebraic Deterministic Gradient Descent
     * Uses Zeckendorf Subtraction to find the exact error polynomial.
     */
    train(inputDorf, targetDorf) {
        let pred = this.forward(inputDorf);
        
        // Exact Algebraic Error = Prediction - Target
        let error = pred.sub(targetDorf);
        
        if (error.getRoots().length === 0) {
            // Perfect match!
            return { error: 0, newBias: this.bias };
        }

        // Apply Derivative Morphism to adjust Bias
        // B_new = B_old - Error
        this.bias = this.bias.sub(error);
        
        return { 
            errorRoots: error.getRoots(), 
            errorSign: error.sign,
            newBiasRoots: this.bias.getRoots(),
            newBiasSign: this.bias.sign
        };
    }

    /**
     * Exact Algebraic Weight & Bias Training
     * Mathematically computes the exact W and B to hit the target.
     * W_new = target / X (Quotient)
     * B_new = target % X (Remainder)
     */
    train_weight(inputX, targetY) {
        let divResult = targetY.div(inputX);
        
        this.weights = divResult.quotient;
        this.bias = divResult.remainder;
        
        return {
            newWeightRoots: this.weights.getRoots(),
            newBiasRoots: this.bias.getRoots()
        };
    }
}

module.exports = { GoldenPerceptron };
