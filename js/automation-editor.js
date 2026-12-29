"use strict";

function AutomationEditor(songObj, exitCallback) {
	const padding = 12;

	let canvas = document.getElementById("canvas-automation-editor");
	let ctx = canvas.getContext("2d");

	let drawWidth = canvas.width - padding * 2;
	let drawHeight = canvas.height - padding * 2;

	let pressed = false;
	canvas.addEventListener("pointerdown", (e) => { pressed = true; pointerListener(e) });
	canvas.addEventListener("pointermove", pointerListener);

	canvas.addEventListener("pointerup", pointerOffListener);
	canvas.addEventListener("pointercancel", pointerOffListener);
	canvas.addEventListener("pointerleave", pointerOffListener);

	let editorTab = "volum";
	let tabs = document.getElementById("automation-tabs");

	tabs.onclick = (e) => {
		if (e.target.dataset.tab)
			editorTab = e.target.dataset.tab;
		else
			return;

		let btns = tabs.querySelectorAll("button");
		btns.forEach(e => {
			e.classList.remove("tab--active");
		});
		e.target.classList.add("tab--active");

		drawBars();
	};

	this.openEditor = function (isHideAuto) {
		let activeIndex = songObj.currentPattern.activeIndex;
		let layerData = songObj.currentPattern.patternData[activeIndex];
		let filter = !!songObj.synths[layerData.synthIndex].filter;
		let fx = !!songObj.synths[layerData.synthIndex].FX;

		let btns = tabs.querySelectorAll("button");
		btns.forEach(e => {
			e.classList.remove("tab--active");
			e.disabled = false;
		});

		if (!filter || isHideAuto) {
			document.getElementById("tab-filtf").disabled = true;
			document.getElementById("tab-filtq").disabled = true;

			if (editorTab == "filtf" || editorTab == "filtq")
				editorTab = "volum"
		}

		if (!fx || isHideAuto) {
			document.getElementById("tab-fxwet").disabled = true;

			if (editorTab == "fxwet")
				editorTab = "volum"
		}

		document.getElementById("tab-" + editorTab).classList.add("tab--active");

		showModal("automation-modal-menu");
		drawBars();
	}

	document.getElementById("button-automation-menu-close").onclick = () => {
		hideModal("automation-modal-menu");
		exitCallback();
	};

	document.getElementById("button-clear-automation").onclick = () => {
		let activeIndex = songObj.currentPattern.activeIndex;
		let layerData = songObj.currentPattern.patternData[activeIndex];

		if (editorTab == "volum")
			showConfirm("Reset note velocities of active layer?", (isOk) => {
				if (!isOk)
					return;

				for (let i = 0; i < songObj.currentPattern.length; i++)
					if (layerData.notes[i])
						layerData.volumes[i] = 0;

				drawBars();
			});

		if (editorTab == "filtf" || editorTab == "filtq")
			showConfirm("Clear filter automation of active layer?", (isOk) => {
				if (!isOk)
					return;

				layerData.filtF = [];
				layerData.filtQ = [];
				drawBars();
			});

		if (editorTab == "fxwet")
			showConfirm("Clear FX automation of active layer?", (isOk) => {
				if (!isOk)
					return;

				layerData.fxWet = [];
				drawBars();
			});
	};

	function pointerOffListener() {
		if (pressed) {
			pressed = false;
		}
	}

	function pointerListener(e) {
		if (!pressed)
			return;

		let wdth = canvas.getBoundingClientRect().width;
		let hght = canvas.getBoundingClientRect().height;

		let x = e.offsetX / wdth * canvas.width - padding - 1;
		let y = e.offsetY / hght * canvas.height - padding - 1;

		let step = drawWidth / songObj.currentPattern.length;
		let stepIndex = Math.floor(x / step);
		if (stepIndex < 0 || stepIndex >= songObj.currentPattern.length)
			return;

		let value = 1 - y / drawHeight;
		value = Math.max(0, value);
		value = Math.min(1, value);

		let activeIndex = songObj.currentPattern.activeIndex;
		let layerData = songObj.currentPattern.patternData[activeIndex];

		let defF = songObj.synths[layerData.synthIndex].filterFreqInput;
		let defQ = songObj.synths[layerData.synthIndex].values.filterQValue;

		switch (editorTab) {
			case "filtf":
				layerData.filtF[stepIndex] = roundTo(value * 5, 100);
				if (!layerData.filtQ[stepIndex] && layerData.filtQ[stepIndex] !== 0)
					layerData.filtQ[stepIndex] = defQ;
				break;

			case "filtq":
				layerData.filtQ[stepIndex] = roundTo(value * 50, 10);
				if (!layerData.filtF[stepIndex] && layerData.filtF[stepIndex] !== 0)
					layerData.filtF[stepIndex] = defF;
				break;

			case "fxwet":
				layerData.fxWet[stepIndex] = roundTo(value, 100);
				break;

			case "volum":
				if (layerData.notes[stepIndex])
					layerData.volumes[stepIndex] = Math.round(Math.max(-99, 100 * (value - 1)));
				break;
		}

		drawBars();
	}

	function roundTo(value, divisor) {
		return Math.round((value + Number.EPSILON) * divisor) / divisor;
	}

	function drawBars() {
		ctx.fillStyle = "black";
		ctx.fillRect(0, 0, canvas.width, canvas.height);

		drawDecorations(ctx, canvas.width, canvas.height, padding, songObj.currentPattern.length);

		let activeIndex = songObj.currentPattern.activeIndex;
		let layerData = songObj.currentPattern.patternData[activeIndex];

		let defF = songObj.synths[layerData.synthIndex].filterFreqInput;
		let defQ = songObj.synths[layerData.synthIndex].values.filterQValue;
		let defW = songObj.synths[layerData.synthIndex].values.FXWetValue;

		let barWidth = drawWidth / songObj.currentPattern.length;

		switch (editorTab) {
			case "filtf":
				drawAutoBars(layerData.filtF, 5, "#b4d", defF);
				break;

			case "filtq":
				drawAutoBars(layerData.filtQ, 50, "#97d", defQ);
				break;

			case "fxwet":
				drawAutoBars(layerData.fxWet, 1, "#4b9", defW);
				break;

			case "volum":
				drawVolumeBars();
				break;
		}

		function drawAutoBars(data, scale, color, deflt) {
			for (let i = 0; i < songObj.currentPattern.length; i++) {
				let value = data[i];

				if (value || value === 0) {
					ctx.fillStyle = color;
					let barHeight = value * drawHeight / scale;
					ctx.fillRect(padding + i * barWidth + 1, padding + drawHeight - barHeight, barWidth - 2, barHeight);
				} else {
					ctx.fillStyle = "#333";
					let barHeight = deflt * drawHeight / scale;
					ctx.fillRect(padding + i * barWidth + 1, padding + drawHeight - barHeight, barWidth - 2, barHeight);
				}
			}
		}

		function drawVolumeBars() {
			for (let i = 0; i < songObj.currentPattern.length; i++) {
				let value = layerData.volumes[i];

				ctx.fillStyle = "#55f";
				if (layerData.notes[i]) {
					let barHeight = drawHeight + value * drawHeight / 100;
					ctx.fillRect(padding + i * barWidth + 1, padding + drawHeight - barHeight, barWidth - 2, barHeight);
				}
			}
		}
	}

	function drawDecorations(context, width, height, padding, divideTo) {
		let dwid = width - padding * 2;
		let dhei = height - padding * 2;
		let y, dy;

		context.strokeStyle = "#555";
		context.strokeRect(1, 1, width - 2, height - 2);

		context.font = "12px sans-serif";
		context.fillStyle = "darkcyan";
		dy = 0.5;
		context.fillText(".50", width - padding - 20, padding + dhei - dhei * dy - 2);
		dy = 0.75;
		context.fillText(".75", width - padding - 20, padding + dhei - dhei * dy - 2);
		dy = 0.25;
		context.fillText(".25", width - padding - 20, padding + dhei - dhei * dy - 2);

		context.strokeStyle = "cyan";
		context.beginPath();

		dy = 0.25;
		y = dhei - dhei * dy
		line(15, y, dwid - 15, y)

		dy = 0.5;
		y = dhei - dhei * dy
		line(-10, y, dwid + 10, y)

		dy = 0.75;
		y = dhei - dhei * dy
		line(15, y, dwid - 15, y)

		context.stroke();

		context.strokeStyle = "darkcyan";
		context.strokeRect(padding, padding, dwid, dhei);

		context.beginPath();
		for (let i = 0; i <= divideTo; i++) {
			let len = width - padding * 2;
			let div = len / divideTo;
			if (i % 4 == 0) {
				line(div * i, dhei, div * i, dhei + 10);
			}
		}

		context.stroke();

		context.strokeStyle = "brown";
		context.beginPath();

		let dx = 0.5;
		let x = dwid - dwid * dx
		line(x, 0, x, dhei);

		line(dwid / 4, dhei / 2 - 20, dwid / 4, dhei / 2 + 20);
		line(dwid / 4 * 3, dhei / 2 - 20, dwid / 4 * 3, dhei / 2 + 20);

		context.stroke();

		function line(x1, y1, x2, y2) {
			context.moveTo(Math.round(x1) + padding, Math.round(y1) + padding);
			context.lineTo(Math.round(x2) + padding, Math.round(y2) + padding);
		}
	}
}