// Wait for DOM to fully load
document.addEventListener('DOMContentLoaded', function() {
    // DOM elements
    const ratioInput = document.getElementById('ratio');
    const coffeeInput = document.getElementById('weight-value');
    const incrementBtn = document.getElementById('increment');
    const decrementBtn = document.getElementById('decrement');
    const totalCoffee = document.getElementById('total-coffee');
    const totalWater = document.getElementById('total-water');
    const pourStepsContainer = document.getElementById('pour-steps');
    const timer = document.getElementById('timer');
    const startBtn = document.getElementById('start');
    const stopBtn = document.getElementById('stop');
    const resetBtn = document.getElementById('reset');
    const processToggle = document.getElementById('process-toggle');
    const processPanel = document.getElementById('process');
    const timelineEl = document.getElementById('timeline');
    const processNow = document.getElementById('process-now');
    const processCount = document.getElementById('process-count');
    
    // Taste sliders
    const aciditySlider = document.getElementById('acidity-slider'); // -1 (syrlig) to 1 (sødme), continuous
    const strengthSlider = document.getElementById('strength-slider'); // 0 (lav), 1 (standard), 2 (høy)
    const STRENGTH_LEVEL = [1, 0, 2];
    
    // State variables
    let coffeeAmount = 20; // g
    let ratio = 15;
    let waterAmount = 300; // ml
    let taste = 0; // -1: most acidity, 0: standard, 1: most sweetness (continuous)
    let strengthLevel = 0; // 0: Standard, 1: Lower Strength, 2: Higher Strength
    let pourSteps = [];
    let finishSec = 210; // when the dripper comes off
    const POUR_RATE = 4; // g/s, so a 60 g pour takes about 15 s
    
    // Stopwatch variables
    let time = 0;
    let isRunning = false;
    let interval = null;
    let lastTime = Date.now();
    
    // Settings, remembered in this browser when possible. Both default to on.
    const settings = { keepAwake: true, sound: true };
    try {
        Object.assign(settings, JSON.parse(localStorage.getItem('v60-settings') || '{}'));
    } catch (err) {
        // Storage unavailable: use the defaults
    }
    
    function saveSettings() {
        try {
            localStorage.setItem('v60-settings', JSON.stringify(settings));
        } catch (err) {
            // Not saved, still works for this visit
        }
    }
    
    // Keep the screen on while the page is open
    let wakeLock = null;
    
    async function keepScreenOn() {
        if (!settings.keepAwake || !('wakeLock' in navigator) || wakeLock || document.visibilityState !== 'visible') return;
        try {
            wakeLock = await navigator.wakeLock.request('screen');
            wakeLock.addEventListener('release', function() {
                wakeLock = null;
            });
        } catch (err) {
            // Not allowed or unsupported: the page works the same without it
            wakeLock = null;
        }
    }
    
    document.addEventListener('visibilitychange', keepScreenOn);
    // Some browsers only grant the lock after a user gesture
    document.addEventListener('pointerdown', keepScreenOn);
    
    // Sound cues. The audio context is created from a click so browsers allow it.
    let audioCtx = null;
    let cueStep = 0;        // last pour we have signalled
    let finishCued = false; // dripper-off signal given
    
    function ensureAudio() {
        if (!audioCtx) {
            try {
                audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            } catch (err) {
                audioCtx = null;
            }
        }
        if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    }
    
    function beep(times, frequency) {
        if (!settings.sound || !audioCtx) return;
        const start = audioCtx.currentTime;
        for (let i = 0; i < times; i++) {
            const at = start + i * 0.25;
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = 'sine';
            osc.frequency.value = frequency;
            gain.gain.setValueAtTime(0.0001, at);
            gain.gain.exponentialRampToValueAtTime(0.3, at + 0.01);
            gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(at);
            osc.stop(at + 0.2);
        }
    }
    
    // Called on every timer tick: one beep when the next pour begins, three at the end
    function checkCues() {
        const t = time / 1000;
        let index = 0;
        pourSteps.forEach((step, i) => {
            if (t >= step.startSec) index = i;
        });
        if (index > cueStep) {
            cueStep = index;
            beep(1, 880);
        }
        if (t >= finishSec && !finishCued) {
            finishCued = true;
            beep(3, 660);
        }
    }
    
    // Settings panel
    const settingsToggle = document.getElementById('settings-toggle');
    const settingsPanel = document.getElementById('settings');
    const awakeSwitch = document.getElementById('setting-awake');
    const soundSwitch = document.getElementById('setting-sound');
    
    awakeSwitch.checked = settings.keepAwake;
    soundSwitch.checked = settings.sound;
    
    settingsToggle.addEventListener('click', function() {
        settingsPanel.hidden = !settingsPanel.hidden;
        settingsToggle.setAttribute('aria-expanded', String(!settingsPanel.hidden));
    });
    
    awakeSwitch.addEventListener('change', function() {
        settings.keepAwake = awakeSwitch.checked;
        saveSettings();
        if (settings.keepAwake) keepScreenOn();
        else if (wakeLock) wakeLock.release();
    });
    
    soundSwitch.addEventListener('change', function() {
        settings.sound = soundSwitch.checked;
        saveSettings();
        if (settings.sound) {
            ensureAudio();
            beep(1, 880); // so you can hear what it sounds like
        }
    });
    
    // Initialize app
    initApp();
    keepScreenOn();
    
    function initApp() {
        // Set up event listeners
        ratioInput.addEventListener('input', updateCalculations);
        coffeeInput.addEventListener('input', updateFromInput);
        incrementBtn.addEventListener('click', incrementValue);
        decrementBtn.addEventListener('click', decrementValue);
        startBtn.addEventListener('click', startTimer);
        stopBtn.addEventListener('click', stopTimer);
        resetBtn.addEventListener('click', resetTimer);
        processToggle.addEventListener('click', toggleProcess);
        
        // Set up taste sliders
        setupSlider(aciditySlider, function(value) {
            taste = value;
        }, 0.06);
        setupSlider(strengthSlider, function(value) {
            strengthLevel = STRENGTH_LEVEL[value];
        });
        
        // Set initial values
        coffeeInput.value = coffeeAmount;
        ratioInput.value = ratio;
        
        // Run initial calculation
        updateCalculations();
    }
    
    function updateFromInput() {
        coffeeAmount = parseFloat(coffeeInput.value) || 0;
        updateCalculations();
    }
    
    function incrementValue() {
        coffeeAmount += 1;
        coffeeInput.value = coffeeAmount;
        updateCalculations();
    }
    
    function decrementValue() {
        coffeeAmount = Math.max(1, coffeeAmount - 1);
        coffeeInput.value = coffeeAmount;
        updateCalculations();
    }
    
    // snap: optional distance from the middle where the slider sticks to standard
    function setupSlider(slider, onChange, snap = 0) {
        const labels = document.querySelectorAll(`.slider-labels[data-for="${slider.id}"] span`);
        const min = Number(slider.min);
        const max = Number(slider.max);
        
        function render() {
            let value = Number(slider.value);
            const middle = (min + max) / 2;
            if (snap && Math.abs(value - middle) < snap) {
                value = middle;
                slider.value = middle;
            }
            slider.style.setProperty('--fill', `${((value - min) / (max - min)) * 100}%`);
            labels.forEach(label => label.classList.toggle('active', Number(label.dataset.value) === value));
            onChange(value);
        }
        
        slider.addEventListener('input', function() {
            render();
            updateCalculations();
        });
        
        // Clicking a label moves the slider there
        labels.forEach(label => label.addEventListener('click', function() {
            slider.value = label.dataset.value;
            slider.dispatchEvent(new Event('input'));
        }));
        
        render();
    }
    
    function updateCalculations() {
        // Update ratio
        ratio = parseFloat(ratioInput.value) || 15;
        
        // Calculate water amount based on coffee amount
        waterAmount = coffeeAmount * ratio;
        
        // Update totals
        totalCoffee.textContent = coffeeAmount.toFixed(1) + " g";
        totalWater.textContent = waterAmount.toFixed(1) + " ml";
        
        // Calculate pour steps
        calculatePourSteps();
        
        // Update display
        renderPourSteps();
        renderTimeline();
        updateProgressBars();
    }
    
    function calculatePourSteps() {
        // Calculate pour amounts based on acidity and strength settings
        const pourAmounts = calculatePourAmounts();
        
        // Calculate cumulative totals
        const totalAmounts = calculateTotalAmounts(pourAmounts);
        
        // Pour times follow Philocoffea's 4:6 guide (Kasuya's own): pours at
        // 0:00, 0:45, 1:30, 2:15 and 2:45, dripper off at 3:30. With more pours
        // the extra ones follow every 30 s, and the finish is 45 s after the last.
        const starts = [];
        for (let i = 0; i < pourAmounts.length; i++) {
            starts.push(i < 4 ? i * 45 : starts[i - 1] + 30);
        }
        const finish = starts[starts.length - 1] + 45;
        finishSec = finish;
        const times = starts.map((start, i) => ({
            start: formatClock(start),
            end: formatClock(i + 1 < starts.length ? starts[i + 1] : finish)
        }));
        
        // Build pour steps array
        pourSteps = [];
        for (let i = 0; i < pourAmounts.length; i++) {
            pourSteps.push({
                timeStart: times[i].start,
                timeEnd: times[i].end,
                amount: pourAmounts[i],
                total: totalAmounts[i],
                startSec: starts[i],
                nextSec: i + 1 < starts.length ? starts[i + 1] : finish,
                // Pouring takes time, but never fills the whole gap to the next pour
                pourSec: Math.min(pourAmounts[i] / POUR_RATE, ((i + 1 < starts.length ? starts[i + 1] : finish) - starts[i]) * 0.8)
            });
        }
    }
    
    function calculatePourAmounts() {
        // The first 40% of the water is split over two pours. The acidity slider
        // moves the split: standard is 50/50, most sweetness 5/12 + 7/12 and most
        // acidity 7/12 + 5/12 (e.g. 50 + 70 ml and 70 + 50 ml at 20 g coffee, 1:15).
        const firstShare = 0.5 - taste / 12;
        const amounts = [
            waterAmount * 0.4 * firstShare,
            waterAmount * 0.4 * (1 - firstShare)
        ];
        
        // The remaining 60% is split over 2, 3 or 4 pours depending on strength
        const laterPours = { 1: [0.30, 0.30], 0: [0.20, 0.20, 0.20], 2: [0.15, 0.15, 0.15, 0.15] }[strengthLevel];
        laterPours.forEach(share => amounts.push(waterAmount * share));
        
        // Round amounts only at the end to preserve decimal precision
        return amounts.map(amount => Math.round(amount * 10) / 10);
    }
    
    function calculateTotalAmounts(pourAmounts) {
        const totalAmounts = [];
        let runningTotal = 0;
        
        for (let amount of pourAmounts) {
            runningTotal += amount;
            // Round to 1 decimal place to handle potential floating point issues
            totalAmounts.push(Math.round(runningTotal * 10) / 10);
        }
        
        return totalAmounts;
    }
    
    function renderPourSteps() {
        pourStepsContainer.innerHTML = '';
        
        pourSteps.forEach((step, index) => {
            const stepElement = document.createElement('div');
            stepElement.className = 'pour-step';

            // Create progress bar
            const progressBar = document.createElement('div');
            progressBar.className = 'progress-bar';
            progressBar.id = `progress-${index}`;
            
            // Create content container
            const content = document.createElement('div');
            content.className = 'step-content';
            
            // Add amount info
            const amount = document.createElement('div');
            amount.className = 'pour-amount';
            amount.innerHTML = `${formatMl(step.total)} ml` +
                (index > 0 ? `<span class="pour-detail">(+${formatMl(step.amount)} ml)</span>` : '');
            
            // Add time info
            const time = document.createElement('div');
            time.className = 'pour-time';
            time.textContent = `${step.timeStart} - ${step.timeEnd}`;
            
            // Assemble elements
            content.appendChild(amount);
            content.appendChild(time);
            stepElement.appendChild(progressBar);
            stepElement.appendChild(content);
            
            pourStepsContainer.appendChild(stepElement);
        });
    }
    
    function updateProgressBars() {
        updateProcess();
        pourSteps.forEach((step, index) => {
            const progressBar = document.getElementById(`progress-${index}`);
            if (!progressBar) return;
            
            const startMs = timeToMs(step.timeStart);
            const endMs = timeToMs(step.timeEnd);
            
            if (time < startMs) {
                // Not started
                progressBar.style.width = '0%';
            } else if (time >= endMs) {
                // Completed
                progressBar.style.width = '100%';
            } else {
                // In progress
                const duration = endMs - startMs;
                const elapsed = time - startMs;
                const percent = Math.min(100, (elapsed / duration) * 100);
                progressBar.style.width = `${percent}%`;
            }
        });
    }
    
    // Whole numbers without decimals, otherwise one decimal (e.g. 81 or 67.5)
    function formatMl(value) {
        return Number.isInteger(value) ? String(value) : value.toFixed(1);
    }
    
    function timeToMs(timeString) {
        const [minutes, seconds] = timeString.split(':').map(Number);
        return (minutes * 60 + seconds) * 1000;
    }
    
    function formatTime(ms) {
        const minutes = Math.floor(ms / 60000);
        const seconds = Math.floor((ms % 60000) / 1000);
        const milliseconds = Math.floor((ms % 1000) / 10);
        
        return `${padZero(minutes)}:${padZero(seconds)}.${padZero(milliseconds, 3)}`;
    }
    
    function toggleProcess() {
        processPanel.hidden = !processPanel.hidden;
        processToggle.textContent = processPanel.hidden ? 'Vis prosess' : 'Skjul prosess';
    }
    
    // Pour blocks, waiting gaps and the finish marker on a time axis
    function renderTimeline() {
        const pct = sec => `${(sec / finishSec) * 100}%`;
        let html = '<div class="timeline-axis"></div>';
        
        for (let sec = 0; sec <= finishSec; sec += 15) {
            const major = sec % 60 === 0;
            html += `<div class="timeline-tick${major ? ' major' : ''}" style="left:${pct(sec)}"></div>`;
            if (major && sec > 0) {
                html += `<div class="timeline-label" style="left:${pct(sec)}">${sec / 60}:00</div>`;
            }
        }
        
        // Waiting gaps, drawn as open boxes between the pours
        pourSteps.forEach((step, i) => {
            const from = step.startSec + step.pourSec;
            const to = i + 1 < pourSteps.length ? step.nextSec : finishSec - 5;
            html += `<div class="timeline-wait" style="left:${pct(from)};width:${((to - from) / finishSec) * 100}%"></div>`;
        });
        
        pourSteps.forEach(step => {
            html += `<div class="timeline-pour" style="left:${pct(step.startSec)};width:${(step.pourSec / finishSec) * 100}%"></div>`;
        });
        html += `<div class="timeline-end" style="left:${pct(finishSec - 5)};width:${(5 / finishSec) * 100}%"></div>`;
        html += '<div class="timeline-playhead" id="playhead"></div>';
        
        timelineEl.innerHTML = html;
    }
    
    // Move the playhead and say what to do right now
    function updateProcess() {
        const playhead = document.getElementById('playhead');
        if (!playhead || !pourSteps.length) return;
        
        const t = time / 1000;
        playhead.style.left = `${Math.min(t / finishSec, 1) * 100}%`;
        
        const clock = sec => formatClock(Math.max(0, Math.ceil(sec)));
        const last = pourSteps[pourSteps.length - 1];
        let now = '';
        let count = '';
        
        if (t >= finishSec) {
            now = 'Fjern dripperen';
        } else {
            const step = pourSteps.find(s => t >= s.startSec && t < s.nextSec);
            if (t < step.startSec + step.pourSec) {
                now = `Hell til ${formatMl(step.total)} ml`;
                count = clock(step.startSec + step.pourSec - t);
            } else if (step === last) {
                now = 'Vent <small>på at vannet renner gjennom</small>';
                count = `Fjern dripperen om ${clock(finishSec - t)}`;
            } else {
                now = 'Vent';
                count = `Neste helling om ${clock(step.nextSec - t)}`;
            }
        }
        
        processNow.innerHTML = now;
        processCount.textContent = count;
    }
    
    // Seconds to "mm:ss"
    function formatClock(totalSeconds) {
        return `${padZero(Math.floor(totalSeconds / 60))}:${padZero(totalSeconds % 60)}`;
    }
    
    function padZero(num, length = 2) {
        return String(num).padStart(length, '0');
    }
    
    function startTimer() {
        if (isRunning) return;
        if (settings.sound) ensureAudio();
        
        lastTime = Date.now();
        
        interval = setInterval(function() {
            const now = Date.now();
            const delta = now - lastTime;
            lastTime = now;
            
            time += delta;
            timer.textContent = formatTime(time);
            updateProgressBars();
            checkCues();
        }, 50);
        
        isRunning = true;
        startBtn.disabled = true;
        stopBtn.disabled = false;
        processToggle.hidden = false;
    }
    
    function stopTimer() {
        if (!isRunning) return;
        
        clearInterval(interval);
        isRunning = false;
        startBtn.disabled = false;
        stopBtn.disabled = true;
    }
    
    function resetTimer() {
        clearInterval(interval);
        isRunning = false;
        time = 0;
        cueStep = 0;
        finishCued = false;
        timer.textContent = formatTime(time);
        startBtn.disabled = false;
        stopBtn.disabled = true;
        processToggle.hidden = true;
        processPanel.hidden = true;
        processToggle.textContent = 'Vis prosess';
        updateProgressBars();
    }
});