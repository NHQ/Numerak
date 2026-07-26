import { useState, useCallback, useRef } from 'react';
import { GoldenDorf } from '../../../../../engine/GoldenDorf.js';
import { CalculusParser, GoldenAST } from '../../../../../engine/CalculusParser.js';
import { MixedDomainAnalyzer } from '../../../../../deep_learning/MixedDomainAnalyzer.js';
import { GoldenLinear } from '../../../../../deep_learning/GoldenLinear.js';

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
    const modelRef = useRef(null);
    const lrRef = useRef(null);
    const targetRef = useRef(null);
    const timerRef = useRef(null);

    const initialize = useCallback(() => {
        let tSegments;
        let targetTanhGlog;
        
        if (targetType === 'tanh') {
            let rawCurve = MixedDomainAnalyzer.generateGeometricTanhGlog(numSteps, 1, amplitude);
            let randomBias = Math.random() * (amplitude * 0.2); // Random offset
            rawCurve = rawCurve.map(y => y + randomBias);
            tSegments = MixedDomainAnalyzer.generateTargetSegmentsFromGlog(rawCurve);
            targetTanhGlog = MixedDomainAnalyzer.evaluateSegmentsToGlogCurve(tSegments);
        } else if (targetType === 'sine') {
            let rawCurve = MixedDomainAnalyzer.generateSineWaveGlog(numSteps, 1, amplitude);
            tSegments = MixedDomainAnalyzer.generateTargetSegmentsFromGlog(rawCurve);
            targetTanhGlog = MixedDomainAnalyzer.evaluateSegmentsToGlogCurve(tSegments);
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
        
        // Instantiate the OOP Layer Framework
        modelRef.current = new GoldenLinear(tSegments.length, phiStartVal, true);
        modelRef.current.forward(new GoldenDorf(asts)); // Cache the input
        
        lrRef.current = new GoldenDorf([CalculusParser.parseMatrix(lrVal.toString())]);
        
        setEpoch(0);
        setLossHistory([]);
        
        let initialOutputs = modelRef.current.lastOutputs;
        let midPhi = modelRef.current.weights[Math.floor(modelRef.current.weights.length / 2)];
        setCurrentPhiStr(`F_${midPhi.getRoots().join('+F_')}`);
        
        updateChartData(targetRef.current.curve, initialOutputs, modelRef.current.lastInput);
    }, [inputVal, phiStartVal, lrVal, numSteps, amplitude, targetType]);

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
        if (!modelRef.current || !targetRef.current) return false;
        
        let tSegments = targetRef.current.segments;
        let model = modelRef.current;
        let X = model.lastInput;
        
        // Forward Pass
        let outputSegments = model.forward(X);
        
        // Backward Pass
        let { anyChanges, totalLossRoots } = model.backward(tSegments);
        
        setLossHistory(prev => [...prev, { epoch: prev.length + 1, loss: totalLossRoots }]);
        
        let midPhi = model.weights[Math.floor(model.weights.length / 2)];
        if (midPhi.getRoots().length > 0) {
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
