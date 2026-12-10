"use strict";

function SongObject(onSynthChangeCallback) {
	this.song = [];
	this.patterns = [];
	this.synthParams = [];
	this.synths = [];
	this.synthNames = [];
	this.sends = [];

	this.title = "";
	this.bpm = 120;
	this.barSteps = 16;
	this.swing = 0;

	this.currentPattern = null;
	this.currentPatternIndex = 0;
	this.currentSynthIndex = 0;
	this.arrangeStartPoint = 0;
	this.synthFill = [];
	this.playableLength = 0;

	this.compressorThreshold = -30;
	this.compressorRatio = 3;
	this.compressor = new Tone.Compressor(this.compressorThreshold, this.compressorRatio);
	this.compressor.toDestination();

	const wam = new WamInit();
	const wamUi = new WamUi(this);
	this.fxPlugins = [];
	this.pluginStates = []; // {name, state}

	this.isPluginLoaded = function (pluginIndex) {
		return !!(this.fxPlugins[pluginIndex]);
	}

	this.setSend = function (synthIndex, sendIndex) {
		this.sends[synthIndex] = sendIndex;
		this.applySend(synthIndex);
	}

	this.applySend = function (synthIndex) {
		let sendIndex = this.sends[synthIndex];
		if (sendIndex === null) {
			this.synths[synthIndex].reconnect(this.compressor);
		} else {
			this.synths[synthIndex].lastSend = sendIndex;
			if (this.fxPlugins[sendIndex]) {
				this.synths[synthIndex].reconnect(this.fxPlugins[sendIndex].node)
			} else {
				console.log("synth " + synthIndex + " disconnected from empty slot " + sendIndex);
			}
		}
	}

	this.restoreSends = function () {
		for (let i = 0; i < this.synths.length; i++)
			this.applySend(i);
	}

	this.storePluginStates = async function () {
		for (let i = 0; i < this.fxPlugins.length; i++) {
			if (this.fxPlugins[i]) {
				let state = await this.fxPlugins[i].wamInstance.audioNode.getState();
				this.pluginStates[i].state = state;
			}
		}
		console.log("WAM states stored");
	}

	this.storeCurrentInstrumentState = async function () {
		let plugin = this.getCurrentSynth().plugin;
		if (!plugin)
			return;

		let state = await plugin.wamInstance.audioNode.getState();
		this.synthParams[this.currentSynthIndex].pluginState.state = state;
		console.log("WAM state stored");
	}

	this.restorePlugins = async function () {
		console.log("Restoring WAM-effects");
		wamUi.showLoadingIndicator(true);

		for (let i = 0; i < this.pluginStates.length; i++) {
			if (!this.pluginStates[i])
				continue;

			let name = this.pluginStates[i].name;
			let state = this.pluginStates[i].state;

			this.fxPlugins[i] = await wam.loadModule(name, true, false);

			if (this.fxPlugins[i]) {
				if (state)
					await this.fxPlugins[i].wamInstance.audioNode.setState(state);
				Tone.connect(this.fxPlugins[i].node, this.compressor);
				wamUi.appendFxGui(this.fxPlugins[i].wamGui, i, this.pluginStates[i].title);
			} else {
				wamUi.showFxSlotError(i, name);
			}
		}

		if (this.pluginStates.length)
			this.restoreSends();

		console.log("Restoring WAM-instruments");
		for (let i = 0; i < this.synths.length; i++) {
			let pState = this.synthParams[i].pluginState;
			await this.restoreSynthPlugin(this.synths[i], pState, true);
		}

		wamUi.showLoadingIndicator(false);
		console.log("WAM restoring ended");
	}

	this.restoreSynthPlugin = async function (synth, pState, isBatch) {
		if (!pState)
			return;

		let plugin = await wam.loadModule(pState.name, isBatch, true);
		if (!plugin)
			return;

		if (pState.state)
			await plugin.wamInstance.audioNode.setState(pState.state);

		synth.setPlugin(plugin);
		wamUi.appendIPluginGui(plugin.wamGui, isBatch);
	}

	this.loadFxPlugin = async function (name, title, pluginIndex) {
		this.fxPlugins[pluginIndex] = await wam.loadModule(name, false, false);
		if (this.fxPlugins[pluginIndex]) {
			Tone.connect(this.fxPlugins[pluginIndex].node, this.compressor);
			this.pluginStates[pluginIndex] = { name: name, title: title, state: null };
			wamUi.appendFxGui(this.fxPlugins[pluginIndex].wamGui, pluginIndex, title);
		} else {
			this.pluginStates[pluginIndex] = null;
			wamUi.resetFxSlotState(pluginIndex);
		}
		this.restoreSends(); // reconnect to same slot on plugin switch
		onSynthChangeCallback();
	}

	this.loadSynthPlugin = async function (name, title) {
		let ind = this.currentSynthIndex;
		this.synths[ind].destroy();
		this.synths[ind] = new WamSynth(this.compressor, this.bpm);
		this.synthNames[ind] = this.generateSynthName(title.split(" ")[0], 1);
		this.restoreSends();

		let plugin = await wam.loadModule(name, false, true);

		if (plugin) {
			this.synths[ind].setPlugin(plugin);
			wamUi.appendIPluginGui(plugin.wamGui);
		} else {
			wamUi.showIPluginError(true);
		}

		this.synthParams[ind] = { pluginState: { name: name, title: title, state: null } };
		let params = DEFAULT_PARAMS.synthPluginState;
		for (let key in params) {
			this.synthParams[ind][key] = params[key];
			synthParamApply(key, this.synthParams[ind][key], this.synths[ind]);
		}

		onSynthChangeCallback(this.synthParams[ind], this.synths[ind], this.synthNames[ind]);
	}

	this.unloadFxPlugin = function (pluginIndex) {
		for (let i = 0; i < this.sends.length; i++)
			if (this.sends[i] == pluginIndex)
				this.synths[i].reconnect(this.compressor);

		if (this.fxPlugins[pluginIndex]) {
			this.fxPlugins[pluginIndex].destroy();
			this.fxPlugins[pluginIndex] = null;
		}
	}

	this.removeFxPluginState = function (pluginIndex) {
		this.pluginStates[pluginIndex] = null;

		for (let i = 0; i < this.sends.length; i++)
			if (this.sends[i] == pluginIndex)
				this.sends[i] = null

		onSynthChangeCallback();
	}

	this.setBpm = function (bpm) {
		Tone.Transport.bpm.value = bpm;
		this.bpm = bpm;
		this.synths.forEach(e => e.setBpm(bpm));
	}

	this.fillSong = function () {
		this.song = [];
		for (let i = 0; i < DEFAULT_PARAMS.minSongBars; i++)
			this.song.push([]);
	}

	this.createEmptySong = function () {
		this.appendSynth("synth1");
		this.createEmptyTrack();
	}

	this.createEmptyTrack = function () {
		this.patterns = [];
		this.patterns.push(new Pattern("A1", this.barSteps));
		this.setCurrentPattern(0);
		this.setCurrentLayerSynthIndex(0);
		this.fillSong();
		this.calculateSynthFill();
	}

	this.deleteCurrentPattern = function () {
		let deleteIndex = this.currentPatternIndex;
		this.patterns.splice(deleteIndex, 1);

		for (let i = 0; i < this.song.length; i++) {
			if (this.song[i].length >= deleteIndex + 1) {
				this.song[i].splice(deleteIndex, 1);
			}
		}

		this.setCurrentPattern(0);
	}

	this.generatePatternName = function (prefix) {
		let patternNames = this.patterns.map(e => e.name);

		let genPrefix = patternNames[patternNames.length - 1];
		let separate = genPrefix.search(/-|\d|\s/);
		if (separate > 0)
			genPrefix = genPrefix.substring(0, separate);

		return generateName(prefix || genPrefix || "A", patternNames, 2);
	}

	this.makeSynth = function (index, name, fromParams) {
		if (this.synths[index])
			this.synths[index].destroy();

		let params = fromParams || DEFAULT_PARAMS.synthState;

		let newSynth;
		if (params.pluginState) {
			newSynth = new WamSynth(this.compressor, this.bpm);
			this.restoreSynthPlugin(newSynth, params.pluginState, true);
		} else {
			newSynth = new Synth(this.compressor, this.bpm);
		}

		let newSynthParamObj = loader.loadSynth(params, newSynth);

		this.synthParams[index] = newSynthParamObj;
		this.synths[index] = newSynth;
		this.synthNames[index] = name || "";

		return newSynth;
	}

	this.appendSynth = function (name, copyFromParams) {
		this.sends[this.synths.length] = null;
		return this.makeSynth(this.synths.length, name, copyFromParams);
	}

	this.resetCurrentSynth = function () {
		let ind = this.currentSynthIndex;
		this.synths[ind].destroy();
		this.synthNames[ind] = "";
		this.makeSynth(ind, this.generateSynthName(null, 1));
		onSynthChangeCallback(this.synthParams[ind], this.synths[ind], this.synthNames[ind]);
		this.restoreSends();
	}

	this.deleteSynth = function (index) {
		this.synths[index].destroy();

		this.synths.splice(index, 1);
		this.synthNames.splice(index, 1);
		this.synthParams.splice(index, 1);
		this.sends.splice(index, 1);

		for (let i = 0; i < this.patterns.length; i++) {
			this.patterns[i].spliceSynth(index);
		}

		this.calculateSynthFill();
	}

	this.generateSynthName = function (prefix, startNumber) {
		return generateName(prefix || "synth", this.synthNames, startNumber);
	}

	this.testSynthOnPattern = function (synthIndex) {
		if (synthIndex === null)
			return true;

		let layerIndex = this.currentPattern.activeIndex;
		if (this.currentPattern.patternData[layerIndex].synthIndex == synthIndex)
			return true;

		if (this.isMonoSynthInCurrentPattern(synthIndex))
			return false;

		if (this.isSynthInCurrentPattern(synthIndex))
			return true;

		let patternBars = Math.ceil(this.currentPattern.length / this.barSteps);
		for (let i = 0; i <= this.song.length - patternBars; i++)
			if (this.song[i][this.currentPatternIndex])
				for (let j = i; j < i + patternBars; j++)
					if (this.synthFill[j][synthIndex])
						return false;

		return true;
	}

	this.setCurrentLayerSynthIndex = function (synthIndex) {
		let layerIndex = this.currentPattern.activeIndex;
		if (this.testSynthOnPattern(synthIndex))
			this.currentPattern.patternData[layerIndex].synthIndex = synthIndex;
	}

	this.isSynthInCurrentPattern = function (synthIndex) {
		if (synthIndex === null)
			return false;

		let pattern = this.currentPattern;
		for (let i = 0; i < pattern.patternData.length; i++) {
			if (pattern.patternData[i].synthIndex == synthIndex)
				return true;
		}

		return false;
	}

	this.isMonoSynthInCurrentPattern = function (synthIndex) {
		if (synthIndex < 0 || !this.synthParams[synthIndex])
			return false;

		if (this.synthParams[synthIndex].pluginState)
			return false;

		return this.isSynthInCurrentPattern(synthIndex);
	}

	this.getCurrentLayerSynthIndex = function () {
		let layerIndex = this.currentPattern.activeIndex;
		return this.currentPattern.patternData[layerIndex].synthIndex;
	}

	this.getCurrentLayerSynthName = function () {
		let index = this.getCurrentLayerSynthIndex();
		return index === null ? null : this.synthNames[index];
	}

	this.getCurrentSynth = function () {
		return this.synths[this.currentSynthIndex];
	}

	this.setCurrentPattern = function (index) {
		this.currentPatternIndex = index;
		this.currentPattern = this.patterns[index];
	}

	this.setCurrentPatternLength = function (len) {
		let tmpLen = this.currentPattern.length;
		this.currentPattern.length = len;

		let collisions = this.calculateSynthFill();

		if (len >= tmpLen && collisions > 0) {
			this.currentPattern.length = tmpLen;
			this.calculateSynthFill();
			return false;
		}

		this.currentPattern.setLength(len);

		return true;
	}

	this.calcSongLength = function () {
		const maxBarsPerPattern = Math.ceil(DEFAULT_PARAMS.maxPatternSteps / this.barSteps);
		let maxLen = 0;

		for (let i = this.song.length - 1; i >= 0; i--) {
			let maxPatternLen = 0;

			for (let j = 0; j < this.song[i].length; j++) {
				if (this.song[i][j]) {
					maxPatternLen = Math.max(maxPatternLen, this.patterns[j].length);
				}
			}

			if (maxPatternLen != 0) {
				maxLen = Math.max(maxLen, i + Math.ceil(maxPatternLen / this.barSteps));
			}

			if (i <= maxLen - maxBarsPerPattern) {
				return maxLen;
			}
		}

		return maxLen;
	}

	this.isSongEmpty = function () {
		if (this.patterns.length > 1)
			return false;

		if (this.calcSongLength() > 0)
			return false;

		if (this.patterns[0].patternData.length > 1)
			return false;

		for (let note of this.patterns[0].patternData[0].notes)
			if (note)
				return false;

		return true;
	}

	this.setBarLength = function (steps) {
		if (this.barSteps == steps)
			return;

		this.barSteps = Math.floor(steps);
		this.createEmptyTrack();
	}

	this.calculateDuration = function (bars) {
		let beats = bars * this.barSteps / 4;
		return beats * (60 / this.bpm);
	}

	this.getSongDuration = function () {
		let totalBars = this.calcSongLength();
		return Math.ceil(this.calculateDuration(totalBars) + this.calculateDuration(1));
	}

	this.getStartPointTime = function () {
		let time = this.calculateDuration(this.arrangeStartPoint);
		return secondsToStr(time);
	}

	this.getEndPointTime = function () {
		let time = this.calculateDuration(this.calcSongLength());
		return secondsToStr(time);
	}

	this.copyPattern = function (copyFromPattern, name) {
		let len = copyFromPattern.length;
		let ptrn = new Pattern(name, len);
		ptrn.colorIndex = copyFromPattern.colorIndex;
		ptrn.patternData = JSON.parse(JSON.stringify(copyFromPattern.patternData));
		this.patterns.push(ptrn);
		this.setCurrentPattern(this.patterns.length - 1);
	}

	this.calculateSynthFill = function (startPoint, endPoint) {
		let collisions = 0;
		if (startPoint === undefined || this.song.length != this.synthFill.length) {
			this.synthFill = [];
			for (let i = 0; i < this.song.length; i++) {
				let col = [];
				col.length = this.synths.length;
				this.synthFill.push(col);
			}

			startPoint = 0;
			endPoint = this.song.length - 1;
		}

		const setPatternFill = (pattern, startPosition) => {
			let patternSynthIndexes = [...new Set(getPatternSynthIndexes(pattern))];

			let patternBars = Math.ceil(pattern.length / this.barSteps);
			for (let i = startPosition; i < startPosition + patternBars; i++) {
				for (let j = 0; j < patternSynthIndexes.length; j++) {
					let row = patternSynthIndexes[j];

					if (this.synthFill[i][row])
						collisions++;

					this.synthFill[i][row] = true;
				}
			}
		}

		for (let i = startPoint; i <= endPoint; i++) {
			for (let j = 0; j < this.song[i].length; j++) {
				if (this.song[i][j]) {
					let ptrn = this.patterns[j];
					setPatternFill(ptrn, i);
				}
			}
		}

		this.playableLength = this.calcSongLength();
		return collisions;
	}

	this.checkSynthConflict = function (patternIndex, position) {
		let pattern = this.patterns[patternIndex];
		let addBars = Math.ceil(pattern.length / this.barSteps) - 1;
		let endPoint = Math.min(this.song.length - 1, position + addBars);

		for (let i = position; i <= endPoint; i++) {
			if (!this.isArrangeCellFree(i, patternIndex))
				return true;
		}

		return false;
	}

	this.isArrangeCellFree = function (col, row) {
		let pattern = this.patterns[row];
		let patternSynthIndexes = getPatternSynthIndexes(pattern);

		for (let i = 0; i < patternSynthIndexes.length; i++) {
			if (this.synthFill[col][patternSynthIndexes[i]]) {
				return false;
			}
		}

		return true;
	}

	this.switchPatterns = function (indexOne, indexTwo) {
		switchElements(this.patterns, indexOne, indexTwo);

		if (this.currentPatternIndex == indexOne)
			this.setCurrentPattern(indexTwo)
		else if (this.currentPatternIndex == indexTwo)
			this.setCurrentPattern(indexOne)

		for (let i = 0; i < this.song.length; i++)
			switchElements(this.song[i], indexOne, indexTwo);

		function switchElements(array, indexO, indexT) {
			let tmp = array[indexO] || null;
			array[indexO] = array[indexT] || null;
			array[indexT] = tmp;
		}
	}

	this.movePattern = function (indexFrom, indexTo) {
		if (indexFrom < 0 || indexFrom >= this.patterns.length) {
			console.log("invalid pattern index: FROM " + indexFrom);
			return;
		}

		if (indexTo < 0 || indexTo >= this.patterns.length) {
			console.log("invalid pattern index: TO " + indexTo);
			return;
		}

		if (indexFrom < indexTo) {
			for (let i = indexFrom; i < indexTo; i++)
				this.switchPatterns(i, i + 1)
		} else {
			for (let i = indexFrom; i > indexTo; i--)
				this.switchPatterns(i - 1, i)
		}
	}

	this.sortPatternsByName = function (isDescending) {
		for (let i = 0; i < this.patterns.length; i++) {
			let tmpIndex = i;
			for (let j = i + 1; j < this.patterns.length; j++) {
				if (comparePatterns(this.patterns[j], this.patterns[tmpIndex], isDescending))
					tmpIndex = j;
			}

			this.switchPatterns(i, tmpIndex);
		}

		function comparePatterns(one, two, isDescending) {
			// return true if one-two in order
			if (!isDescending && (one.name <= two.name))
				return true;

			if (isDescending && (one.name >= two.name))
				return true;

			return false;
		}
	}

	this.cleanup = function () {
		// Delete layers without notes or assigned synth
		for (let i = this.patterns.length - 1; i >= 0; i--) {
			for (let j = this.patterns[i].patternData.length - 1; j >= 0; j--) {

				let empty = true;
				for (let k = 0; k < this.patterns[i].length; k++)
					if (this.patterns[i].patternData[j].notes[k]) {
						empty = false;
						break;
					}

				if (empty)
					this.patterns[i].patternData[j].synthIndex = null;

				if (this.patterns[i].patternData[j].synthIndex === null)
					if (this.patterns[i].patternData.length > 1) {
						this.patterns[i].activeIndex = j;
						this.patterns[i].deleteActiveLayer();
					}
			}

			if (this.patterns.length > 1)
				if (this.patterns[i].patternData[0].synthIndex === null) {
					this.setCurrentPattern(i)
					this.deleteCurrentPattern();
				}
		}

		if (this.patterns.length <= 1)
			return;

		// Replace pattern duplicates with "origin"
		for (let i = 0; i < this.patterns.length - 1; i++)
			for (let j = i + 1; j < this.patterns.length; j++)
				if (comparePatterns(this.patterns[i], this.patterns[j]))
					for (let k = 0; k < this.song.length; k++)
						if (this.song[k][j]) {
							this.song[k][j] = false;
							this.song[k][i] = true;
						}

		// Delete unused patterns
		for (let i = this.patterns.length - 1; i >= 0; i--) {
			let used = false;
			for (let j = 0; j < this.song.length; j++)
				if (this.song[j][i]) {
					used = true;
					break;
				}

			if (!used && this.patterns.length > 1) {
				this.setCurrentPattern(i)
				this.deleteCurrentPattern();
			}
		}
	}

	this.getCleanSynthParams = function (synthIndex) {
		let params = this.synthParams[synthIndex];
		let packed = {};
		for (let key in params)
			packed[key] = params[key];

		if (!params.pluginState)
			for (let osc of ["osc1", "osc2", "osc3", "lfo1", "lfo2"])
				if (packed["synth-" + osc + "-type"] != "custom")
					packed["synth-" + osc + "-partials"] = "";

		return packed;
	}

	function comparePatterns(ptrn1, ptrn2) {
		if (ptrn1.length != ptrn2.length)
			return false;

		if (ptrn1.patternData.length != ptrn2.patternData.length)
			return false;

		for (let i = 0; i < ptrn1.patternData.length; i++) {
			if (ptrn1.patternData[i].synthIndex != ptrn2.patternData[i].synthIndex)
				return false;

			if (!compareArrays(ptrn1.patternData[i].notes, ptrn2.patternData[i].notes, false))
				return false;

			if (!compareArrays(ptrn1.patternData[i].lengths, ptrn2.patternData[i].lengths, false))
				return false;

			if (!compareArrays(ptrn1.patternData[i].volumes, ptrn2.patternData[i].volumes, false))
				return false;

			if (!compareArrays(ptrn1.patternData[i].filtF, ptrn2.patternData[i].filtF, true))
				return false;

			if (!compareArrays(ptrn1.patternData[i].filtQ, ptrn2.patternData[i].filtQ, true))
				return false;

			if (!compareArrays(ptrn1.patternData[i].fxWet, ptrn2.patternData[i].fxWet, true))
				return false;
		}

		return true;
	}

	function compareArrays(arr1, arr2, isStrict) {
		let len = Math.max(arr1.length, arr2.length);

		for (let i = 0; i < len; i++) {
			let a = arr1[i] || null;
			let b = arr2[i] || null;

			if (isStrict) {
				if (arr1[i] === 0)
					a = 0;

				if (arr2[i] === 0)
					b = 0;
			}

			if (a !== b)
				return false;
		}

		return true;
	}

	function getPatternSynthIndexes(pattern) {
		let patternSynthIndexes = [];
		for (let i = 0; i < pattern.patternData.length; i++) {
			let synthIndex = pattern.patternData[i].synthIndex;
			if (synthIndex !== null)
				patternSynthIndexes.push(synthIndex);
		}

		return patternSynthIndexes;
	}

	function generateName(prefix, givenArray, startIndex) {
		let index = startIndex;

		if (startIndex === undefined)
			index = givenArray.length + 1;

		let name = String(prefix) + (index || "");

		while (givenArray.some(e => e == name))
			name = String(prefix) + ++index;

		return name;
	}

	function secondsToStr(time) {
		let minutes = String(Math.floor(time / 60));
		let seconds = String(Math.floor(time % 60));
		let decimal = String(Math.floor((time - Math.floor(time)) * 100));

		if (minutes.length == 1)
			minutes = "0" + minutes;

		if (seconds.length == 1)
			seconds = "0" + seconds;

		if (decimal.length == 1)
			decimal = "0" + decimal;

		return minutes + ":" + seconds + "." + decimal;
	}
}