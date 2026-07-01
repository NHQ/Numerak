import { useState, useCallback, useRef } from 'react';
import { GoldenDorf } from '../../../engine/GoldenDorf.js';
import { CalculusParser, GoldenAST } from '../../../engine/CalculusParser.js';
import { MixedDomainAnalyzer } from '../../../deep_learning/MixedDomainAnalyzer.js';

export function useGoldenTrainer() {
    const [isTraining, setIsTraining] = useState(false);
    const [epoch, setEpoch] = useState(0);
    const [maxEpochs, setMaxEpochs] = useState(10);
    const [lossHistory, setLossHistory] = useState([]);
    
    // UI Data States
    const [chartData, setChartData] = useState([]);
    const [currentPhiStr, setCurrentPhiStr] = useState("F_3");
    const [targetType, setTargetType] = useState('tanh'); // 'tanh' or 'random'
    
    // Metaparameters
    const [inputVal, setInputVal] = useState(6);
    const [phiStartVal, setPhiStartVal] = useState(3);
    const [lrVal, setLrVal] = useState(2);
    const [numSteps, setNumSteps] = useState(30);
    const [amplitude, setAmplitude] = useState(30); // G-Ordinal Index (e.g. 30 -> F_30)
    const [batchSize, setBatchSize] = useState(1);
    const [uiDelay, setUiDelay] = useState(250);

    // Refs for the training loop state
    const phiRef = useRef(null);
    const xRef = useRef(null);
    const lrRef = useRef(null);
    const targetRef = useRef(null);
    const timerRef = useRef(null);

    const initialize = useCallback(() => {
        let tSegments;
        let targetTanhGlog;
        
        if (targetType === 'tanh') {
            targetTanhGlog = MixedDomainAnalyzer.generateGeometricTanhGlog(numSteps, 1, amplitude);
            let randomBias = Math.random() * (amplitude * 0.2); // Random offset
            targetTanhGlog = targetTanhGlog.map(y => y + randomBias);
            tSegments = MixedDomainAnalyzer.generateTargetSegmentsFromGlog(targetTanhGlog);
        } else {
            tSegments = MixedDomainAnalyzer.generateRandomPolynomialSegments(numSteps);
            targetTanhGlog = MixedDomainAnalyzer.evaluateSegmentsToGlogCurve(tSegments);
        }
        
        targetRef.current = { curve: targetTanhGlog, segments: tSegments };
        
        // Generate Input Dorf as 'inputVal' instances of 1 (F_2)
        let roots = [];
        for (let i = 0; i < inputVal; i++) {
            roots.push(2);
        }
        let reduced = GoldenDorf.reduceZeckendorf(roots);
        let asts = reduced.map(n => {
            let ast = new GoldenAST();
            ast.set(1, n);
            return ast;
        });
        xRef.current = new GoldenDorf(asts);
        
        // Initialize an Array of Phis (one for each segment!)
        let phis = [];
        for (let i = 0; i < tSegments.length; i++) {
            phis.push(new GoldenDorf([CalculusParser.parseMatrix(phiStartVal.toString())]));
        }
        phiRef.current = phis;
        
        lrRef.current = new GoldenDorf([CalculusParser.parseMatrix(lrVal.toString())]);
        
        setEpoch(0);
        setLossHistory([]);
        setCurrentPhiStr(`F_${phis[Math.floor(phis.length / 2)].getRoots().join('+F_')}`);
        
        let initialOutputs = phis.map(phi => xRef.current.mulUnreduced(phi));
        updateChartData(targetRef.current.curve, initialOutputs, xRef.current);
    }, [inputVal, phiStartVal, lrVal, numSteps, amplitude]);

    const updateChartData = (targetCurveGlog, outputSegments, inputDorf) => {
        const outCurveGlog = MixedDomainAnalyzer.evaluateSegmentsToGlogCurve(outputSegments);
        
        // Input curve evaluated by repeating inputDorf
        const inputSegments = new Array(outputSegments.length).fill(inputDorf);
        const inputCurveGlog = MixedDomainAnalyzer.evaluateSegmentsToGlogCurve(inputSegments);
        
        const newData = [];
        for (let i = 0; i < targetCurveGlog.length; i++) {
            newData.push({
                step: i,
                Target: targetCurveGlog[i],
                Output: outCurveGlog[i] || 0,
                Input: inputCurveGlog[i] || 0,
            });
        }
        
        setChartData(newData);
    };

    const runEpoch = useCallback(() => {
        if (!phiRef.current || !targetRef.current) return false;
        
        let tSegments = targetRef.current.segments;
        let phis = phiRef.current;
        let X = xRef.current;
        
        let outputSegments = [];
        let totalLoss = 0;
        let anyChanges = false;
        let newPhis = [];
        
        for (let i = 0; i < tSegments.length; i++) {
            let Phi_i = phis[i];
            let T_i = tSegments[i];
            
            // Forward Pass: Y_i = X * Phi_i
            let Y_i = X.mulUnreduced(Phi_i);
            outputSegments.push(Y_i);
            
            let Y_alg = new GoldenDorf([]).add(Y_i);
            
            // Algebraic Loss: L_i = T_i - Y_alg
            let L_i = T_i.sub(Y_alg);
            
            let numLossRoots = L_i.getRoots().length;
            totalLoss += numLossRoots;
            
            if (numLossRoots === 0) {
                newPhis.push(Phi_i); // Perfect match for this segment
                continue;
            }
            
            anyChanges = true;
            let lossSign = L_i.sign;
            L_i.sign = 1;
            
            // Gradient: dPhi = L_i / X
            let gradient = L_i.div(X).quotient;
            
            let correction;
            if (lrRef.current.getRoots().length > 0 && Math.max(...lrRef.current.getRoots()) > 2) {
                correction = gradient.div(lrRef.current).quotient;
            } else {
                correction = gradient;
            }
            
            // Apply Update
            let newPhi;
            if (lossSign === 1) {
                newPhi = Phi_i.add(correction);
            } else {
                newPhi = Phi_i.sub(correction);
            }
            
            // Prevent structural collapse
            if (newPhi.sign === -1 || newPhi.getRoots().length === 0) {
                let fallbackAst = new GoldenAST();
                fallbackAst.set(1, 2);
                newPhi = new GoldenDorf([fallbackAst]);
            } else {
                // Reduce Zeckendorf mathematically to keep AST clean
                let rawRoots = newPhi.getRoots();
                let reducedRoots = GoldenDorf.reduceZeckendorf(rawRoots);
                let asts = reducedRoots.map(r => {
                    let a = new GoldenAST();
                    a.set(1, r);
                    return a;
                });
                newPhi = new GoldenDorf(asts);
            }
            
            newPhis.push(newPhi);
        }
        
        phiRef.current = newPhis;
        setLossHistory(prev => [...prev, { epoch: prev.length + 1, loss: totalLoss }]);
        
        if (newPhis.length > 0) {
            let midPhi = newPhis[Math.floor(newPhis.length / 2)];
            setCurrentPhiStr(`F_${midPhi.getRoots().join('+F_')}`);
        }
        
        updateChartData(targetRef.current.curve, outputSegments, X);
        
        return anyChanges; // Halt when ALL segments are perfectly matched
    }, []);

    const startTraining = useCallback(() => {
        if (isTraining) return;
        initialize();
        setIsTraining(true);
        
        let currentEpoch = 0;
        
        timerRef.current = setInterval(() => {
            let continueTraining = true;
            for (let b = 0; b < batchSize; b++) {
                if (currentEpoch >= maxEpochs) {
                    continueTraining = false;
                    break;
                }
                continueTraining = runEpoch();
                if (!continueTraining) break;
                currentEpoch++;
            }
            
            setEpoch(currentEpoch);
            
            if (!continueTraining || currentEpoch >= maxEpochs) {
                clearInterval(timerRef.current);
                setIsTraining(false);
            }
            
        }, uiDelay); // Configurable delay
        
    }, [isTraining, maxEpochs, initialize, runEpoch, batchSize, uiDelay]);

    const stopTraining = useCallback(() => {
        if (timerRef.current) {
            clearInterval(timerRef.current);
        }
        setIsTraining(false);
    }, []);

    return {
        isTraining,
        epoch,
        maxEpochs, setMaxEpochs,
        lossHistory,
        chartData,
        currentPhiStr,
        targetType, setTargetType,
        inputVal, setInputVal,
        phiStartVal, setPhiStartVal,
        lrVal, setLrVal,
        numSteps, setNumSteps,
        amplitude, setAmplitude,
        batchSize, setBatchSize,
        uiDelay, setUiDelay,
        startTraining,
        stopTraining,
        initialize
    };
}
