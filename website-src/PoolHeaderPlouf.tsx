// @ts-nocheck
/**
 * PoolHeaderPlouf — PoolHeaderPlouf
 * 100% self-contained: one file, React 18 + the imports below. Fonts load from
 * Google Fonts; images/media load from cdn.header.design.
 *
 *
 */
'use client'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { useEffect, useRef, useState } from 'react'

/* three r160 RoomEnvironment, inlined so reflections look the same on newer three */
const RoomEnvironment = (() => {
  const { BackSide, BoxGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PointLight, Scene } = THREE
class RoomEnvironment extends Scene {

	constructor( renderer = null ) {

		super();

		const geometry = new BoxGeometry();
		geometry.deleteAttribute( 'uv' );

		const roomMaterial = new MeshStandardMaterial( { side: BackSide } );
		const boxMaterial = new MeshStandardMaterial();

		let intensity = 5;

		if ( renderer !== null && renderer._useLegacyLights !== true ) intensity = 900;

		const mainLight = new PointLight( 0xffffff, intensity, 28, 2 );
		mainLight.position.set( 0.418, 16.199, 0.300 );
		this.add( mainLight );

		const room = new Mesh( geometry, roomMaterial );
		room.position.set( - 0.757, 13.219, 0.717 );
		room.scale.set( 31.713, 28.305, 28.591 );
		this.add( room );

		const box1 = new Mesh( geometry, boxMaterial );
		box1.position.set( - 10.906, 2.009, 1.846 );
		box1.rotation.set( 0, - 0.195, 0 );
		box1.scale.set( 2.328, 7.905, 4.651 );
		this.add( box1 );

		const box2 = new Mesh( geometry, boxMaterial );
		box2.position.set( - 5.607, - 0.754, - 0.758 );
		box2.rotation.set( 0, 0.994, 0 );
		box2.scale.set( 1.970, 1.534, 3.955 );
		this.add( box2 );

		const box3 = new Mesh( geometry, boxMaterial );
		box3.position.set( 6.167, 0.857, 7.803 );
		box3.rotation.set( 0, 0.561, 0 );
		box3.scale.set( 3.927, 6.285, 3.687 );
		this.add( box3 );

		const box4 = new Mesh( geometry, boxMaterial );
		box4.position.set( - 2.017, 0.018, 6.124 );
		box4.rotation.set( 0, 0.333, 0 );
		box4.scale.set( 2.002, 4.566, 2.064 );
		this.add( box4 );

		const box5 = new Mesh( geometry, boxMaterial );
		box5.position.set( 2.291, - 0.756, - 2.621 );
		box5.rotation.set( 0, - 0.286, 0 );
		box5.scale.set( 1.546, 1.552, 1.496 );
		this.add( box5 );

		const box6 = new Mesh( geometry, boxMaterial );
		box6.position.set( - 2.193, - 0.369, - 5.547 );
		box6.rotation.set( 0, 0.516, 0 );
		box6.scale.set( 3.875, 3.487, 2.986 );
		this.add( box6 );


		// -x right
		const light1 = new Mesh( geometry, createAreaLightMaterial( 50 ) );
		light1.position.set( - 16.116, 14.37, 8.208 );
		light1.scale.set( 0.1, 2.428, 2.739 );
		this.add( light1 );

		// -x left
		const light2 = new Mesh( geometry, createAreaLightMaterial( 50 ) );
		light2.position.set( - 16.109, 18.021, - 8.207 );
		light2.scale.set( 0.1, 2.425, 2.751 );
		this.add( light2 );

		// +x
		const light3 = new Mesh( geometry, createAreaLightMaterial( 17 ) );
		light3.position.set( 14.904, 12.198, - 1.832 );
		light3.scale.set( 0.15, 4.265, 6.331 );
		this.add( light3 );

		// +z
		const light4 = new Mesh( geometry, createAreaLightMaterial( 43 ) );
		light4.position.set( - 0.462, 8.89, 14.520 );
		light4.scale.set( 4.38, 5.441, 0.088 );
		this.add( light4 );

		// -z
		const light5 = new Mesh( geometry, createAreaLightMaterial( 20 ) );
		light5.position.set( 3.235, 11.486, - 12.541 );
		light5.scale.set( 2.5, 2.0, 0.1 );
		this.add( light5 );

		// +y
		const light6 = new Mesh( geometry, createAreaLightMaterial( 100 ) );
		light6.position.set( 0.0, 20.0, 0.0 );
		light6.scale.set( 1.0, 0.1, 1.0 );
		this.add( light6 );

	}

	dispose() {

		const resources = new Set();

		this.traverse( ( object ) => {

			if ( object.isMesh ) {

				resources.add( object.geometry );
				resources.add( object.material );

			}

		} );

		for ( const resource of resources ) {

			resource.dispose();

		}

	}

}

function createAreaLightMaterial( intensity ) {

	const material = new MeshBasicMaterial();
	material.color.setScalar( intensity );
	return material;

}
  return RoomEnvironment
})()

const FONTS = ["https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@800;900&family=DM+Mono:wght@400;500&family=Instrument+Sans:wght@500;600;700&family=Titan+One&display=swap"]

const CSS = String.raw`
.hd-plouf { position: relative; min-height: 100vh; }
.hd-plouf {
  --pool: #0B0D11;
  --deep: #07090D;
  --navy: #14171E;
  --cream: #E7E9EE;
  --coral: #F59E0B;
  --sun: #FB7C2A;
  --mint: #22C55E;

  --f-word: "Titan One", "Arial Rounded MT Bold", system-ui, sans-serif;
  --f-cond: "Big Shoulders Display", "Arial Narrow", sans-serif;
  --f-ui: "Instrument Sans", system-ui, sans-serif;
  --f-mono: "DM Mono", ui-monospace, monospace;

  --gutter: clamp(16px, 3.9vw, 56px);
  --topbar-h: clamp(76px, 8vw, 110px);
}
.hd-plouf, .hd-plouf *, .hd-plouf::before, .hd-plouf *::before, .hd-plouf::after, .hd-plouf *::after { box-sizing: border-box; }
.hd-plouf { background: var(--pool); }
.hd-plouf { margin: 0; background: var(--pool); color: var(--cream); font-family: var(--f-ui); -webkit-font-smoothing: antialiased; overflow-x: clip; }
.hd-plouf a { color: inherit; text-decoration: none; }
.hd-plouf .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.hd-plouf .curtain { position: absolute; inset: 0; z-index: 200; display: flex; pointer-events: none; }
.hd-plouf .curtain span { flex: 1; height: 100%; will-change: transform; }
.hd-plouf .curtain span:nth-child(1) { background: var(--deep); }
.hd-plouf .curtain span:nth-child(2) { background: var(--coral); }
.hd-plouf .curtain span:nth-child(3) { background: var(--sun); }
.hd-plouf .curtain span:nth-child(4) { background: var(--mint); }
.hd-plouf .curtain span:nth-child(5) { background: var(--cream); }
.hd-plouf .cursor { position: fixed; left: 0; top: 0; z-index: 300; pointer-events: none; display: none; }
.hd-plouf.has-cursor .cursor { display: block; }
.hd-plouf.has-cursor, .hd-plouf.has-cursor a { cursor: none; }
.hd-plouf .cursor-dot { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; background: var(--cream); box-shadow: 0 0 0 2px var(--navy); transition: transform .35s cubic-bezier(.2,.8,.2,1), opacity .3s; opacity: 0; }
.hd-plouf .cursor.is-on .cursor-dot { opacity: 1; }
.hd-plouf .cursor.is-hover .cursor-dot { transform: scale(4.6); background: var(--sun); box-shadow: none; }
.hd-plouf .cursor.is-down .cursor-dot { transform: scale(.7); }
.hd-plouf .cursor.is-hover.is-down .cursor-dot { transform: scale(3.8); }
.hd-plouf .cursor-lab { position: absolute; transform: translate(-50%, -50%); font: 800 13px/1 var(--f-cond); letter-spacing: .04em; text-transform: uppercase; color: var(--navy); white-space: nowrap; opacity: 0; transition: opacity .2s; }
.hd-plouf .cursor.is-hover .cursor-lab { opacity: 1; }
.hd-plouf .cursor.is-splash .cursor-lab { opacity: .9; color: var(--cream); transform: translate(16px, 14px); font-size: 12px; }
.hd-plouf .topbar { position: fixed; z-index: 120; top: 0; left: 0; right: 0; height: var(--topbar-h); padding: 0 var(--gutter); display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; pointer-events: none; }
.hd-plouf .topbar > * { pointer-events: auto; }
.hd-plouf .status { justify-self: start; margin: 0; display: inline-flex; align-items: center; gap: 10px; padding: 10px 16px 10px 13px; border-radius: 999px; background: var(--navy); box-shadow: inset 0 0 0 2px rgba(247,241,227,.9); font: 600 clamp(11px, .4vw + 8px, 14px)/1.1 var(--f-ui); letter-spacing: .01em; }
.hd-plouf .status em { font-style: normal; }
.hd-plouf .status .s-short { display: none; }
.hd-plouf .status b { font-weight: 700; font-variant-numeric: tabular-nums; }
.hd-plouf .status-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--mint); box-shadow: 0 0 0 0 rgba(94,214,180,.7); animation: hd-plouf-pulse 1.8s infinite; }
@keyframes hd-plouf-pulse { 0% { box-shadow: 0 0 0 0 rgba(94,214,180,.7); } 70% { box-shadow: 0 0 0 9px rgba(94,214,180,0); } 100% { box-shadow: 0 0 0 0 rgba(94,214,180,0); } }
.hd-plouf .badge { display: block; width: clamp(70px, 6.4vw, 96px); }
.hd-plouf .badge svg { display: block; width: 100%; height: auto; overflow: visible; }
.hd-plouf .badge-ring { fill: none; stroke: var(--cream); stroke-width: 26; }
.hd-plouf .badge-stripes { fill: none; stroke: var(--coral); stroke-width: 26; stroke-dasharray: 18.06 18.06; transform-origin: 60px 60px; transform: rotate(-11deg); }
.hd-plouf .badge-hole { fill: var(--navy); }
.hd-plouf .badge text { font: 400 15px var(--f-word); fill: var(--sun); letter-spacing: .02em; }
.hd-plouf .pass { justify-self: end; display: inline-flex; align-items: center; gap: 8px; padding: 12px 18px; border-radius: 999px; background: var(--sun); color: var(--navy); font: 700 clamp(12px, .4vw + 9px, 15px)/1 var(--f-ui); transition: background .3s, color .3s; }
.hd-plouf .pass svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; transition: transform .4s cubic-bezier(.2,.8,.2,1); }
.hd-plouf .pass:hover { background: var(--cream); }
.hd-plouf .pass:hover svg { transform: translate(2px, -2px) rotate(45deg); }
.hd-plouf .hero { position: relative; height: 100vh; height: 100svh; min-height: 560px; overflow: hidden; background: var(--pool); }
.hd-plouf .hero-bg { position: absolute; inset: -12%; will-change: transform; background:
  radial-gradient(120% 80% at 50% 0%, #3A7DE6 0%, transparent 60%),
  repeating-linear-gradient(0deg, rgba(11,36,99,.18) 0 2px, transparent 2px 64px),
  repeating-linear-gradient(90deg, rgba(11,36,99,.18) 0 2px, transparent 2px 64px), var(--pool); }
.hd-plouf .hero-bg canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.hd-plouf .rope { position: absolute; z-index: 4; left: 0; right: 0; top: calc(var(--topbar-h) - 4px); margin: 0; display: flex; justify-content: center; gap: clamp(18px, 3.4vw, 56px); padding: 0 var(--gutter); font: 900 clamp(13px, .55vw + 9px, 18px)/1 var(--f-cond); letter-spacing: .06em; text-transform: uppercase; }
.hd-plouf .rope::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 8px; margin-top: -4px; z-index: -1; border-radius: 4px;
  background: repeating-linear-gradient(90deg, var(--coral) 0 16px, var(--navy) 16px 18px, var(--cream) 18px 34px, var(--navy) 34px 36px); }
.hd-plouf .rope span { position: relative; padding: 7px 12px 6px; background: var(--pool); border-radius: 6px; box-shadow: inset 0 0 0 2px var(--cream); }
.hd-plouf .rope .rope-hi { background: var(--sun); color: var(--navy); box-shadow: none; }
.hd-plouf .title { position: absolute; z-index: 1; left: 50%; top: 50%; margin: 0; translate: -50% -50%;  will-change: transform; font-weight: 400; line-height: 1; }
.hd-plouf .word { display: flex; align-items: flex-end; font: 400 22vw/.86 var(--f-word); color: var(--cream); letter-spacing: -.01em; white-space: nowrap; }
.hd-plouf .l { position: relative; display: inline-block; transform: rotate(var(--r)) translateY(var(--dy)); transform-origin: 50% 100%; }
.hd-plouf .li { display: inline-block; transform-origin: 50% 100%; will-change: transform; }
.hd-plouf .drop { position: absolute; left: 50%; top: -.2em; width: .17em; margin-left: -.085em; overflow: visible; will-change: transform; }
.hd-plouf .drop path { fill: var(--sun); }
.hd-plouf .drop .drop-hi { fill: none; stroke: var(--cream); stroke-width: 3.2; stroke-linecap: round; opacity: .9; }
.hd-plouf .view { position: absolute; z-index: 2; inset: 0; }
.hd-plouf .view canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; opacity: 0; }
.hd-plouf .view-fallback { display: none; position: absolute; left: 50%; top: 52%; width: min(40vw, 380px); aspect-ratio: 1; transform: translate(-50%, -50%) rotateX(58deg); }
.hd-plouf .view-fallback span { position: absolute; inset: 0; border-radius: 50%; background: repeating-conic-gradient(var(--coral) 0 22.5deg, var(--cream) 0 45deg); -webkit-mask: radial-gradient(circle, transparent 36%, #000 37%); mask: radial-gradient(circle, transparent 36%, #000 37%); }
.hd-plouf.no-gl .view-fallback { display: block; }
.hd-plouf .stamp { position: absolute; z-index: 3; left: calc(var(--gutter) + 1vw); top: 25%; width: clamp(96px, 9vw, 136px); aspect-ratio: 1; }
.hd-plouf .stamp-ring { position: absolute; inset: 0; width: 100%; height: 100%; animation: hd-plouf-spin 18s linear infinite; overflow: visible; }
.hd-plouf .stamp-ring circle { fill: var(--coral); }
.hd-plouf .stamp-ring text { font: 900 19.5px var(--f-cond); letter-spacing: .09em; fill: var(--cream); }
@keyframes hd-plouf-spin { to { transform: rotate(360deg); } }
.hd-plouf .stamp-c { position: absolute; inset: 27%; margin: 0; border-radius: 50%; background: var(--cream); color: var(--navy); display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: .9; }
.hd-plouf .stamp-c b { font: 400 clamp(24px, 2.4vw, 36px)/.9 var(--f-word); }
.hd-plouf .stamp-c span { font: 900 clamp(9px, .7vw, 12px)/1 var(--f-cond); text-transform: uppercase; letter-spacing: .1em; }
.hd-plouf .foot { position: absolute; z-index: 4; left: var(--gutter); right: var(--gutter); bottom: clamp(24px, 4.6vh, 56px); display: flex; justify-content: flex-end; align-items: flex-end; gap: 24px; pointer-events: none; }
.hd-plouf .tag { text-align: right; }
.hd-plouf .tag p { margin: 0; }
.hd-plouf .tag-k { font: 400 clamp(22px, 1.6vw + 8px, 34px)/1 var(--f-word); color: var(--sun); }
.hd-plouf .tag-t { font: 900 clamp(26px, 2.3vw + 8px, 46px)/.92 var(--f-cond); text-transform: uppercase; letter-spacing: .01em; margin-top: 6px !important; }
.hd-plouf .tag-h { font: 600 clamp(11px, .35vw + 9px, 14px)/1 var(--f-ui); margin-top: 10px !important; opacity: .85; }
.hd-plouf .scroll { position: absolute; z-index: 4; left: 50%; bottom: 14px; margin: 0; transform: translateX(-50%); display: flex; flex-direction: row; align-items: center; gap: 10px;  font: 900 12px/1 var(--f-cond); letter-spacing: .16em; text-transform: uppercase; }
.hd-plouf .scroll i { position: relative; width: 2px; height: 22px; background: rgba(247,241,227,.3); border-radius: 2px; overflow: hidden; }
.hd-plouf .scroll i::after { content: ""; position: absolute; left: -2px; top: -8px; width: 6px; height: 8px; border-radius: 50% 50% 50% 50% / 60% 60% 40% 40%; background: var(--sun); animation: hd-plouf-drip 1.8s cubic-bezier(.5,0,.75,0) infinite; }
@keyframes hd-plouf-drip { 0% { transform: translateY(0); } 80%, 100% { transform: translateY(32px); } }
.hd-plouf .band { position: relative; height: 70vh; min-height: 420px; background: var(--navy); overflow: hidden; display: flex; flex-direction: column; justify-content: center; }
.hd-plouf .ribbon { position: relative; width: 130%; margin-left: -15%; overflow: hidden; white-space: nowrap; }
.hd-plouf .ribbon-track { display: inline-flex; align-items: center; gap: clamp(20px, 2.6vw, 44px); padding-right: clamp(20px, 2.6vw, 44px); will-change: transform; }
.hd-plouf .ribbon-a { background: var(--sun); color: var(--navy); transform: rotate(-4deg); padding: clamp(14px, 1.6vw, 26px) 0; }
.hd-plouf .ribbon-a span { font: 400 clamp(54px, 7vw, 120px)/1 var(--f-word); text-transform: uppercase; }
.hd-plouf .ribbon-a i { font-style: normal; color: var(--coral); font: 400 clamp(40px, 5vw, 80px)/1 var(--f-word); }
.hd-plouf .ribbon-b { background: var(--cream); color: var(--coral); transform: rotate(2.5deg); margin-top: -12px; padding: clamp(10px, 1.1vw, 18px) 0; }
.hd-plouf .ribbon-b span { font: 900 clamp(34px, 4vw, 66px)/1 var(--f-cond); text-transform: uppercase; }
.hd-plouf .ribbon-b i { font-style: normal; color: var(--pool); font-size: clamp(18px, 2vw, 30px); }
.hd-plouf .after { height: 60vh; background: var(--cream); color: var(--navy); display: grid; place-items: center; }
.hd-plouf .after p { font: 900 clamp(28px, 3vw, 54px)/1 var(--f-cond); text-transform: uppercase; margin: 0; text-align: center; padding: 0 var(--gutter); }
@media (max-width: 900px) {
.hd-plouf .stamp { top: auto; bottom: 30%; left: auto; right: var(--gutter); }
.hd-plouf .scroll { display: none; }
}
@media (max-width: 640px) {
.hd-plouf .status { padding: 9px 12px; font-size: 11px; }
.hd-plouf .status .s-long { display: none; }
.hd-plouf .status .s-short { display: inline; }
.hd-plouf .pass { padding: 11px 14px; font-size: 12px; }
.hd-plouf .rope { gap: 8px; font-size: 11px; top: calc(var(--topbar-h) + 2px); }
.hd-plouf .rope span { padding: 6px 8px 5px; }
.hd-plouf .rope span:last-child { display: none; }
.hd-plouf .stamp { width: 76px; top: 45%; bottom: auto; left: 16px; right: auto; }
.hd-plouf .foot { justify-content: center; }
.hd-plouf .tag { text-align: center; }
}
@media (prefers-reduced-motion: reduce) {
.hd-plouf .stamp-ring, .hd-plouf .status-dot, .hd-plouf .scroll i::after { animation: none; }
}
`

/* static markup — the effect below brings it to life */
const MARKUP = String.raw`
<div class="cursor" id="cursor" aria-hidden="true"><span class="cursor-dot"></span><span class="cursor-lab" id="cursorLab"></span></div>
<header class="topbar" id="topbar">
  <p class="status"><i class="status-dot"></i><span><em class="s-long">WSwift live · CPU </em><em class="s-short">Live · </em><b id="statusTemp">24.6</b>°C</span></p>
  <a href="#top" class="badge" id="badge" aria-label="WSwift, replay the intro" data-cursor="again!">
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <circle class="badge-ring" cx="60" cy="60" r="46"/>
      <circle class="badge-stripes" cx="60" cy="60" r="46"/>
      <circle class="badge-hole" cx="60" cy="60" r="27"/>
      <text x="60" y="66" text-anchor="middle">WSWIFT</text>
    </svg>
  </a>
  <a href="https://github.com/jojin1709/WSwift/releases/latest/download/WSwift_0.4.0_x64-setup.exe" class="pass" data-cursor="get">Download <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12 12 4M5.5 4H12v6.5"/></svg></a>
</header>
<main id="ploufRoot">
  <section class="hero" id="top" aria-label="WSwift header">
    <div class="curtain" id="curtain" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
    <div class="hero-bg" id="heroBg" aria-hidden="true"><canvas id="pool"></canvas></div>
    <p class="rope" id="rope"><span>Swift on Windows</span><span class="rope-hi">xtool iOS</span><span>No Mac required</span></p>
    <h1 class="title" id="title">
      <span class="sr-only">WSwift - Swift on Windows without a Mac</span>
      <span class="word" id="word" aria-hidden="true">
        <span class="l" style="--r:-5deg;--dy:.02em"><span class="li">S</span></span>
        <span class="l" style="--r:3deg;--dy:-.04em"><span class="li">W</span></span>
        <span class="l l-o" style="--r:-2deg;--dy:.03em"><span class="li">I</span>
          <svg class="drop" id="drop" viewBox="0 0 40 56"><path d="M20 2C20 2 4 24 4 35a16 16 0 0 0 32 0C36 24 20 2 20 2Z"/><path class="drop-hi" d="M12 36c0 5 3 8 7 9"/></svg>
        </span>
        <span class="l" style="--r:4deg;--dy:-.02em"><span class="li">F</span></span>
        <span class="l" style="--r:-3deg;--dy:.04em"><span class="li">T</span></span>
      </span>
    </h1>
    <div class="view" id="view" aria-hidden="true" data-cursor="splash!">
      <canvas id="gl"></canvas>
      <div class="view-fallback"><span></span></div>
    </div>
    <div class="stamp" id="stamp" aria-hidden="true">
      <svg class="stamp-ring" viewBox="0 0 200 200">
        <defs><path id="stampPath" d="M100 100m-78 0a78 78 0 1 1 156 0a78 78 0 1 1-156 0"/></defs>
        <circle cx="100" cy="100" r="96"/>
        <text><textPath href="#stampPath">DOCTOR ON DUTY ✱ 11 CHECKS ✱ NO MAC NEEDED ✱</textPath></text>
      </svg>
      <p class="stamp-c"><b>11</b><span>checks</span></p>
    </div>
    <div class="foot" id="foot">
      <div class="tag">
        <p class="tag-k">¡Today!</p>
        <p class="tag-t">A whole Xcode<br>in one app.</p>
        <p class="tag-h">WSL2 · xtool · GitHub Actions</p>
      </div>
    </div>
    <p class="scroll" id="scrollHint"><span>Look around</span><i></i></p>
  </section>
  <section class="band" aria-label="At the kiosk">
    <div class="ribbon ribbon-a"><div class="ribbon-track" data-speed="-1">
      <span>Swift 6.4</span><i>✱</i><span>Tauri v2</span><i>✱</i><span>Rust</span><i>✱</i><span>WSL2</span><i>✱</i>
      <span>Swift 6.4</span><i>✱</i><span>Tauri v2</span><i>✱</i><span>Rust</span><i>✱</i><span>WSL2</span><i>✱</i>
    </div></div>
    <div class="ribbon ribbon-b"><div class="ribbon-track" data-speed="1">
      <span>Local iOS builds</span><i>●</i><span>Cloud Mac</span><i>●</i><span>Cloud Preview</span><i>●</i><span>USBIPD iPhone</span><i>●</i>
      <span>Local iOS builds</span><i>●</i><span>Cloud Mac</span><i>●</i><span>Cloud Preview</span><i>●</i><span>USBIPD iPhone</span><i>●</i>
    </div></div>
  </section>
  <section class="after"><p>Unsigned IPAs need AltStore or Sideloadly. Free Apple ID builds expire in 7 days.</p></section>
</main>
`

export default function PoolHeaderPlouf() {
  // bumping the key remounts the hero, which replays its intro
  const [run, setRun] = useState(0)
  return <Scene key={run} onReplay={() => setRun((n) => n + 1)} />
}

function Scene({ onReplay }) {
  const ref = useRef(null)
  useEffect(() => {
    FONTS.forEach((href) => {
      if (document.querySelector(`link[href="${href}"]`)) return
      const l = document.createElement('link')
      l.rel = 'stylesheet'; l.href = href
      document.head.appendChild(l)
    })
    return runHero(ref.current, onReplay)
  }, [])
  return (
    <>
      <style>{CSS}</style>
      <div ref={ref} className="hd-plouf is-pre" dangerouslySetInnerHTML={{ __html: MARKUP }} />
    </>
  )
}

/* =====================================================================
   The hero's original scripts, run against this component only. `document`
   and `window` below are thin wrappers: queries stay inside the hero, the
   old <html>/<body> is this component's root, and every listener, timer and
   animation frame is released when the component unmounts.
   ===================================================================== */
function runHero(rootEl, onReplay) {
  let alive = true
  const cleanups = [], timers = new Set()
  const G = globalThis, D = G.document
  const __replay = () => { G.scrollTo(0, 0); onReplay() }
  const addEventListener = (t, f, o) => { G.addEventListener(t, f, o); cleanups.push(() => G.removeEventListener(t, f, o)) }
  const removeEventListener = (t, f, o) => G.removeEventListener(t, f, o)
  const requestAnimationFrame = (f) => (alive ? G.requestAnimationFrame(f) : 0)
  const cancelAnimationFrame = (id) => G.cancelAnimationFrame(id)
  const setTimeout = (f, ms, ...a) => { const id = G.setTimeout(() => { timers.delete(id); if (alive) f(...a) }, ms); timers.add(id); return id }
  const setInterval = (f, ms, ...a) => { const id = G.setInterval(() => { if (alive) f(...a) }, ms); timers.add(id); return id }
  const clearTimeout = (id) => { timers.delete(id); G.clearTimeout(id) }
  const clearInterval = (id) => { timers.delete(id); G.clearInterval(id) }
  const isRootSel = (s) => /^\s*(html|body|:root)\s*$/.test(s)
  const document = new Proxy(D, {
    get(t, k) {
      switch (k) {
        case 'documentElement': case 'body': return rootEl
        case 'querySelector': return (s) => (isRootSel(s) ? rootEl : rootEl.querySelector(s))
        case 'querySelectorAll': return (s) => rootEl.querySelectorAll(s)
        case 'getElementById': return (id) => rootEl.querySelector('#' + CSS_ESCAPE(id))
        case 'getElementsByClassName': return (c) => rootEl.getElementsByClassName(c)
        case 'getElementsByTagName': return (n) => rootEl.getElementsByTagName(n)
        case 'addEventListener': return (ty, f, o) => { t.addEventListener(ty, f, o); cleanups.push(() => t.removeEventListener(ty, f, o)) }
        case 'createElement': return (tag, o) => { const el = t.createElement(tag, o); if (String(tag).toLowerCase() === 'img') el.crossOrigin = 'anonymous'; return el }
      }
      const v = Reflect.get(t, k)
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
  const LIBS = { gsap, ScrollTrigger }
  const window = new Proxy(G, {
    get(t, k) {
      if (k in LIBS) return LIBS[k]
      switch (k) {
        case 'document': return document
        case 'addEventListener': return addEventListener
        case 'removeEventListener': return removeEventListener
        case 'requestAnimationFrame': return requestAnimationFrame
        case 'setTimeout': return setTimeout
        case 'setInterval': return setInterval
        case 'clearTimeout': return clearTimeout
        case 'clearInterval': return clearInterval
      }
      const v = Reflect.get(t, k)
      return typeof v === 'function' && /^[a-z]/.test(String(k)) ? v.bind(t) : v
    },
    set(t, k, v) { return Reflect.set(t, k, v) },
  })
  const self = window
  // CDN images are CORS-enabled: ask for it so canvases/WebGL can read them
  const Image = function (w, h) { const i = new G.Image(w, h); i.crossOrigin = 'anonymous'; return i }
  const CSS_ESCAPE = (s) => (G.CSS && G.CSS.escape ? G.CSS.escape(s) : s);
  gsap.registerPlugin(ScrollTrigger);

  /* classic (non-module) scripts share this scope, like globals on a page */

  ;
  const modules = [
      async () => {
        const __m_gl = (() => {
        /* PLOUF — 3D stage (three r160, everything built in code, no models).
         *
         * Centre piece: a striped swim ring with a rubber duck sitting in the hole and a waving PLOUF pennant.
         * Around it: pool toys on slow orbits (beach ball, lemon slice, ice lollies, starfish, sunglasses,
         * flip-flop, mini ring, duckling, watermelon wedge, ice cubes).
         *
         * Motion is the bar-topas.ch hero, ported 1:1:
         *   enter  = easeOutBack(state.enter, 1.4)  → ring scales from 0 and unwinds (1 - enter) * 4 rad of spin
         *   orbit radius grows with k = clamp(enter * 1.2 - .1); toys scale in with k
         *   toys push each other apart (sphere collisions, 2 passes), bounce off the ring + flag,
         *   and the mouse (ray onto plane z = 0) shoves them; offsets spring home with exp(-dt * .9)
         *   exit   = state.p (scroll through the hero): ring rises + grows, orbits widen, shadow fades
         * Added: state.splash — a click kicks every toy away from the click point and makes the ring "boing".
         *
         * Exposes createStage(canvas, state) → { resize(), render(dt, t) } or throws if WebGL fails.
         */




        const C = {
          coral: '#F59E0B', cream: '#E7E9EE', sun: '#FB7C2A', mint: '#22C55E', pool: '#171A21', navy: '#14171E',
          duck: '#FFD21F', beak: '#FF8A1E', lemon: '#FFE45C', rind: '#3FA34D', melon: '#FF4D5E', wood: '#D9A86C', pink: '#FF8FB1',
        };

        const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
        const easeOutBack = (t, s = 1.7) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
        function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

        /* ---------- materials ---------- */
        const vinyl = (o = {}) => new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, ...o });
        const rubber = (color) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.3 });
        const matte = (color, r = 0.6) => new THREE.MeshStandardMaterial({ color, roughness: r });

        function canvasTex(w, h, draw) {
          const c = document.createElement('canvas'); c.width = w; c.height = h;
          draw(c.getContext('2d'), w, h);
          const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
          return t;
        }
        /* n alternating stripes along u (= around the ring for a torus) */
        const stripes = (n, a, b) => canvasTex(512, 8, (g, w, h) => { for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect((i * w) / n, 0, w / n + 1, h); } });

        /* ---------- pieces ---------- */
        function swimRing(R, r, n, a, b) {
          const m = new THREE.Mesh(new THREE.TorusGeometry(R, r, 40, 120), vinyl({ map: stripes(n, a, b) }));
          m.rotation.x = Math.PI / 2; // lie flat in XZ
          return m;
        }

        function duck(scale = 1) {
          const g = new THREE.Group();
          const yellow = rubber(C.duck);
          const body = new THREE.Mesh(new THREE.SphereGeometry(0.62, 40, 28), yellow);
          body.scale.set(1.25, 0.82, 1);
          const tail = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), yellow);
          tail.scale.set(1, 0.8, 0.8); tail.position.set(-0.68, 0.26, 0); tail.rotation.z = 0.7;
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.4, 36, 26), yellow);
          head.position.set(0.42, 0.72, 0);
          const beak = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 14), rubber(C.beak));
          beak.scale.set(1.15, 0.42, 0.85); beak.position.set(0.8, 0.64, 0);
          const wingGeo = new THREE.SphereGeometry(0.32, 24, 16);
          const wings = [1, -1].map((s) => { const w = new THREE.Mesh(wingGeo, yellow); w.scale.set(1.2, 0.6, 0.35); w.position.set(-0.06, 0.12, s * 0.58); w.rotation.z = 0.35; return w; });
          const eyeM = new THREE.MeshPhysicalMaterial({ color: '#111522', roughness: 0.15, clearcoat: 1 });
          const eyes = [1, -1].map((s) => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 12), eyeM); e.position.set(0.7, 0.84, s * 0.2); return e; });
          g.add(body, tail, head, beak, ...wings, ...eyes);
          g.scale.setScalar(scale);
          return g;
        }

        /* Flag on a stick. wave(t) bends the cloth like the reference's flag pick. */
        async function flag() {
          const g = new THREE.Group();
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.1, 12), matte(C.wood, 0.5));
          pole.position.y = 1.05;
          const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), vinyl({ color: C.sun }));
          knob.position.y = 2.12;
          try { await document.fonts.load('80px "Titan One"'); } catch (e) { /* fallback font is fine */ }
          const tex = canvasTex(512, 300, (c, w, h) => {
            c.fillStyle = C.coral;
            c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h * 0.5); c.lineTo(0, h); c.closePath(); c.fill();
            c.fillStyle = C.cream; c.font = '88px "Titan One", sans-serif'; c.textBaseline = 'middle';
            c.fillText('WSWIFT', 26, h * 0.52);
          });
          const W = 1.15, H = 0.68;
          const geo = new THREE.PlaneGeometry(W, H, 24, 6);
          geo.translate(W / 2, 0, 0);
          const cloth = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, alphaTest: 0.5, transparent: false, roughness: 0.75 }));
          // pennant: keep only the triangle visible, using the texture alpha
          tex.premultiplyAlpha = false;
          cloth.position.set(0.03, 1.72, 0);
          g.add(pole, knob, cloth);
          const base = geo.attributes.position.array.slice();
          const pos = geo.attributes.position;
          const wave = (t, amp = 1) => {
            for (let i = 0; i < pos.count; i++) {
              const x = base[i * 3], y = base[i * 3 + 1];
              const k = x / W;
              pos.array[i * 3 + 2] = Math.sin(x * 5.2 - t * 5.5 + y * 1.2) * 0.1 * k * amp;
              pos.array[i * 3 + 1] = y - k * k * 0.06 * amp;
            }
            pos.needsUpdate = true;
            geo.computeVertexNormals();
          };
          return { group: g, wave };
        }

        function beachBall(r = 0.42) {
          // equirect texture: 6 gores around, white caps at the poles
          const tex = canvasTex(512, 256, (g, w, h) => {
            const cols = [C.coral, C.cream, C.sun, C.cream, C.mint, C.cream];
            cols.forEach((c, i) => { g.fillStyle = c; g.fillRect((i * w) / 6, 0, w / 6 + 1, h); });
            g.fillStyle = C.cream; g.fillRect(0, 0, w, h * 0.09); g.fillRect(0, h * 0.91, w, h * 0.09);
          });
          return new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32), vinyl({ map: tex }));
        }

        function lemonSlice(r = 0.38) {
          const face = canvasTex(256, 256, (g, w) => {
            g.fillStyle = '#F3D23A'; g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, 7); g.fill();
            g.fillStyle = '#FFF6C9'; g.beginPath(); g.arc(w / 2, w / 2, w * 0.44, 0, 7); g.fill();
            g.fillStyle = C.lemon;
            for (let i = 0; i < 9; i++) {
              const a = (i / 9) * Math.PI * 2, b = ((i + 1) / 9) * Math.PI * 2;
              g.beginPath(); g.moveTo(w / 2 + Math.cos(a + 0.06) * 12, w / 2 + Math.sin(a + 0.06) * 12);
              g.arc(w / 2, w / 2, w * 0.4, a + 0.08, b - 0.08); g.closePath(); g.fill();
            }
          });
          const side = matte('#F3C928', 0.5);
          const top = new THREE.MeshPhysicalMaterial({ map: face, roughness: 0.35, clearcoat: 0.8 });
          return new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.1, 48), [side, top, top]);
        }

        function iceLolly(a, b) {
          const g = new THREE.Group();
          // two-tone pop: the side faces of RoundedBoxGeometry map v along y, so a split texture paints top / bottom
          const tex = canvasTex(8, 256, (c, w, h) => { c.fillStyle = a; c.fillRect(0, 0, w, h * 0.46); c.fillStyle = b; c.fillRect(0, h * 0.46, w, h); });
          const pop = new THREE.Mesh(new RoundedBoxGeometry(0.4, 0.72, 0.17, 5, 0.085), new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.25, clearcoat: 1 }));
          const stick = new THREE.Mesh(new RoundedBoxGeometry(0.09, 0.42, 0.035, 3, 0.017), matte(C.wood, 0.7));
          stick.position.y = -0.5;
          g.add(pop, stick);
          g.children.forEach((m) => (m.position.y += 0.12));
          return g;
        }

        function starfish(r = 0.42) {
          const s = new THREE.Shape();
          const n = 5, inner = r * 0.42;
          for (let i = 0; i <= n * 2; i++) {
            const a = (i / (n * 2)) * Math.PI * 2 + Math.PI / 2;
            const rr = i % 2 ? inner : r;
            const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
            if (i === 0) s.moveTo(x, y);
            else {
              const am = ((i - 0.5) / (n * 2)) * Math.PI * 2 + Math.PI / 2;
              const rm = (i % 2 ? r : inner) * 0.78 + (i % 2 ? inner : r) * 0.22;
              s.quadraticCurveTo(Math.cos(am) * rm, Math.sin(am) * rm, x, y);
            }
          }
          const geo = new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 4, curveSegments: 6 });
          geo.center();
          return new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ color: '#FF7A45', roughness: 0.55, clearcoat: 0.3 }));
        }

        function sunglasses() {
          const g = new THREE.Group();
          const frame = vinyl({ color: C.pink });
          const lens = new THREE.MeshPhysicalMaterial({ color: '#122047', roughness: 0.05, metalness: 0.2, clearcoat: 1, transparent: true, opacity: 0.88 });
          for (const s of [-1, 1]) {
            const rim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.038, 12, 40), frame); rim.position.x = s * 0.22;
            const l = new THREE.Mesh(new THREE.CircleGeometry(0.16, 32), lens); l.position.x = s * 0.22;
            const temple = new THREE.Mesh(new RoundedBoxGeometry(0.035, 0.035, 0.42, 2, 0.015), frame); temple.position.set(s * 0.38, 0.04, -0.2);
            g.add(rim, l, temple);
          }
          const bridge = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.025, 8, 16, Math.PI), frame); bridge.position.y = 0.04;
          g.add(bridge);
          return g;
        }

        function flipFlop() {
          const g = new THREE.Group();
          const s = new THREE.Shape();
          // footprint: wide toe, narrow waist, round heel
          s.moveTo(0, -0.42);
          s.bezierCurveTo(0.17, -0.42, 0.17, -0.18, 0.13, -0.05);
          s.bezierCurveTo(0.1, 0.06, 0.2, 0.18, 0.18, 0.3);
          s.bezierCurveTo(0.16, 0.45, -0.14, 0.47, -0.17, 0.3);
          s.bezierCurveTo(-0.19, 0.18, -0.1, 0.06, -0.13, -0.05);
          s.bezierCurveTo(-0.17, -0.18, -0.17, -0.42, 0, -0.42);
          const geo = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3, curveSegments: 16 });
          geo.center();
          const sole = new THREE.Mesh(geo, rubber(C.mint));
          const strapM = rubber(C.coral);
          for (const s2 of [-1, 1]) {
            const strap = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 8, 24, Math.PI * 0.62), strapM);
            strap.position.set(s2 * 0.02, 0.1, 0.03);
            strap.rotation.set(0, s2 * 1.1, Math.PI / 2 + (s2 > 0 ? 0 : Math.PI));
            g.add(strap);
          }
          g.add(sole);
          return g;
        }

        function watermelon() {
          const s = new THREE.Shape();
          const R = 0.5, a0 = -Math.PI / 2 - 0.5, a1 = -Math.PI / 2 + 0.5;
          s.moveTo(0, 0.12); s.lineTo(Math.cos(a0) * R, Math.sin(a0) * R + 0.12);
          s.absarc(0, 0.12, R, a0, a1, false); s.lineTo(0, 0.12);
          const geo = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 2, curveSegments: 24 });
          geo.center();
          const red = new THREE.Color(C.melon).convertSRGBToLinear(), wht = new THREE.Color('#F4F7DE').convertSRGBToLinear(), grn = new THREE.Color(C.rind).convertSRGBToLinear();
          geo.computeBoundingBox();
          const top = geo.boundingBox.max.y;
          const p = geo.attributes.position; const col = new Float32Array(p.count * 3);
          for (let i = 0; i < p.count; i++) {
            const d = Math.hypot(p.getX(i), p.getY(i) - top);
            const c = d > 0.47 ? grn : d > 0.42 ? wht : red;
            col.set([c.r, c.g, c.b], i * 3);
          }
          geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
          const g = new THREE.Group();
          g.add(new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.4, clearcoat: 0.6 })));
          const seedM = matte('#1d1410', 0.3);
          const r = rng(9);
          for (let i = 0; i < 6; i++) {
            const sd = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), seedM);
            sd.scale.set(0.7, 1.3, 0.4);
            sd.position.set((r() - 0.5) * 0.28, top - 0.18 - r() * 0.15, 0.09);
            g.add(sd);
          }
          return g;
        }

        function iceCube() {
          return new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.34, 0.34, 4, 0.06),
            new THREE.MeshPhysicalMaterial({ color: '#CFEFFF', roughness: 0.06, clearcoat: 1, transparent: true, opacity: 0.62, ior: 1.31, specularIntensity: 1 }));
        }

        function contactShadow(w, d) {
          const tex = canvasTex(256, 256, (g, s) => {
            const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
            gr.addColorStop(0, 'rgba(5,18,60,.85)'); gr.addColorStop(0.45, 'rgba(5,18,60,.35)'); gr.addColorStop(1, 'rgba(5,18,60,0)');
            g.fillStyle = gr; g.fillRect(0, 0, s, s);
          });
          const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
          m.rotation.x = -Math.PI / 2; m.renderOrder = -1;
          return m;
        }

        /* ---------- stage ---------- */
        async function createStage(canvas, state) {
          const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
          if (!renderer.getContext()) throw new Error('no webgl');
          renderer.outputColorSpace = THREE.SRGBColorSpace;
          renderer.toneMapping = THREE.ACESFilmicToneMapping;
          renderer.toneMappingExposure = 1.05;
          renderer.shadowMap.enabled = true;
          renderer.shadowMap.type = THREE.PCFSoftShadowMap;
          const mobile = matchMedia('(pointer: coarse)').matches;
          let dpr = Math.min(devicePixelRatio || 1, mobile ? 1.6 : 2);
          renderer.setPixelRatio(dpr);

          const scene = new THREE.Scene();
          const pmrem = new THREE.PMREMGenerator(renderer);
          scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
          scene.environmentIntensity = 0.55;

          // lights: warm key with a tight soft shadow, cool rim, pool-blue bounce from below
          const keyPos = [4.6, 6.2, 2.8];
          const key = new THREE.DirectionalLight('#FFF0D6', 3);
          key.position.set(...keyPos);
          key.castShadow = true;
          Object.assign(key.shadow.camera, { left: -2.8, right: 2.8, top: 2.8, bottom: -2.8, near: 2, far: 20 });
          key.shadow.mapSize.set(mobile ? 768 : 1024, mobile ? 768 : 1024);
          key.shadow.bias = -0.0004; key.shadow.normalBias = 0.018; key.shadow.radius = 3;
          scene.add(key, key.target);
          const rim = new THREE.DirectionalLight('#E8F6FF', 2.2); rim.position.set(-5, 3.5, -4);
          const hemi = new THREE.HemisphereLight('#FFF6E8', '#1B4FB0', 0.7);
          const front = new THREE.DirectionalLight('#FFEBD6', 0.7); front.position.set(0, 1.5, 8);
          scene.add(rim, hemi, front);

          const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);

          // centre piece
          const spin = new THREE.Group();
          const body = new THREE.Group();
          body.position.y = -0.2;
          const ring = swimRing(1.22, 0.5, 8, C.coral, C.cream);
          const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.12, 16), vinyl({ color: C.cream }));
          valve.position.set(0, 0.5, 1.22); valve.rotation.x = 0;
          const d = duck(0.95); d.position.set(0, -0.05, 0); d.rotation.y = -0.5;
          const f = await flag();
          f.group.position.set(-1.05, 0.2, -0.55);
          f.group.rotation.set(0, 0.9, 0.08);
          body.add(ring, valve, d, f.group);
          spin.add(body);
          scene.add(spin);

          const shadow = contactShadow(4.4, 3.2);
          shadow.position.y = -1.5;
          scene.add(shadow);

          // orbiting toys
          const r = rng(77);
          const toys = [
            beachBall(), lemonSlice(), iceLolly(C.coral, C.sun), starfish(), sunglasses(), flipFlop(),
            swimRing(0.27, 0.11, 6, C.mint, C.cream), duck(0.34), watermelon(), iceCube(), iceLolly(C.mint, C.pool), iceCube(),
          ];
          const box = new THREE.Box3(), sph = new THREE.Sphere();
          const orbit = toys.map((m, i, all) => {
            const g = new THREE.Group(); g.add(m); scene.add(g);
            box.setFromObject(m).getBoundingSphere(sph);
            const o = {
              g, a: (i / all.length) * Math.PI * 2 + r() * 0.3,
              rad: 2.7 + r() * 1.3, y: -1.3 + r() * 3,
              sp: (0.08 + r() * 0.1) * (r() < 0.5 ? -1 : 1), ph: r() * 6,
              rot: new THREE.Vector3((r() - 0.5) * 1.6, (r() - 0.5) * 1.6, (r() - 0.5) * 1.6),
              s: 0.72 + r() * 0.3, r0: sph.radius * 0.82,
              off: new THREE.Vector3(), vel: new THREE.Vector3(), pos: new THREE.Vector3(), cr: 0,
            };
            g.rotation.set(r() * 6, r() * 6, r() * 6);
            o.rot0 = o.rot.clone();
            return o;
          });
          scene.traverse((o) => { if (o.isMesh && !o.material.isMeshBasicMaterial) { o.castShadow = true; o.receiveShadow = true; } });

          // collisions + mouse shove (same constants as the reference)
          const tmp = new THREE.Vector3();
          const ray = new THREE.Raycaster();
          const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
          const mouse = new THREE.Vector3(99, 99, 0);
          const click = new THREE.Vector3();
          const ndc = new THREE.Vector2();
          const solids = [{ c: new THREE.Vector3(), r: 0 }, { c: new THREE.Vector3(), r: 0 }];
          const push = (o, nx, ny, nz, depth, strength) => {
            o.off.x += nx * depth; o.off.y += ny * depth; o.off.z += nz * depth;
            o.vel.x += nx * depth * strength; o.vel.y += ny * depth * strength; o.vel.z += nz * depth * strength;
            o.rot.x += (Math.random() - 0.5) * depth * 8; o.rot.z += (Math.random() - 0.5) * depth * 8;
          };

          const sm = { x: 0, y: 0 };
          let boing = 0, lastSplash = 0;
          let W = 1, H = 1;

          function resize() {
            const p = canvas.parentElement;
            W = Math.max(1, p.clientWidth); H = Math.max(1, p.clientHeight);
            renderer.setSize(W, H, false);
          }
          resize();

          // frame-time watchdog: drop the pixel ratio if we run slow
          let slow = 0;
          function render(dt, t) {
            const s = state.hero;
            const asp = W / H;
            const portrait = asp < 0.85;
            sm.x += (s.mx - sm.x) * Math.min(1, dt * 3);
            sm.y += (s.my - sm.y) * Math.min(1, dt * 3);
            const enter = easeOutBack(clamp(s.enter), 1.4);
            const exit = s.p;

            camera.position.set(sm.x * 0.6, 0.5 - sm.y * 0.3, portrait ? 14 : 10);
            camera.lookAt(0, portrait ? 0.95 : 0.25, 0);
            camera.aspect = asp; camera.updateProjectionMatrix();

            // click splash: impulse to every toy + a damped "boing" on the ring
            if (state.splash && state.splash.id !== lastSplash) {
              lastSplash = state.splash.id;
              ndc.set(state.splash.x, -state.splash.y);
              ray.setFromCamera(ndc, camera);
              if (ray.ray.intersectPlane(plane, click)) {
                for (const o of orbit) {
                  tmp.subVectors(o.pos, click); const dd = Math.max(0.4, tmp.length()); tmp.normalize();
                  const k = 2.6 / dd;
                  o.vel.addScaledVector(tmp, k * 3.2); o.vel.y += k * 1.2;
                  o.rot.x += (Math.random() - 0.5) * 8 * k; o.rot.z += (Math.random() - 0.5) * 8 * k;
                }
                boing = 1;
              }
            }
            boing *= Math.exp(-dt * 2.2);
            const wob = Math.sin(t * 18) * boing * 0.08;

            const base = (portrait ? 0.56 : 0.66);
            spin.scale.set(
              Math.max(0.001, base * enter * (1 + exit * 0.5) * (1 + wob)),
              Math.max(0.001, base * enter * (1 + exit * 0.5) * (1 - wob)),
              Math.max(0.001, base * enter * (1 + exit * 0.5) * (1 + wob)));
            spin.rotation.y = t * 0.42 + sm.x * 0.7 + (1 - enter) * 4 + exit * 2.4;
            spin.rotation.x = 0.5 + sm.y * 0.15 - exit * 0.4;
            spin.rotation.z = Math.sin(t * 0.7) * 0.05;
            // DROP: landscape sits the ring lower so the O of the wordmark stays readable above it
            const drop = portrait ? 0 : -1.05;
            spin.position.y = drop + Math.sin(t * 1.25) * 0.09 + exit * 3.2;
            shadow.position.y = drop - 1.5;
            f.wave(t, 1);
            key.target.position.set(0, spin.position.y + 0.4, 0);
            key.position.set(keyPos[0], spin.position.y + 0.4 + keyPos[1], keyPos[2]);

            shadow.material.opacity = clamp(enter) * (1 - exit) * (0.8 - Math.sin(t * 1.25) * 0.15);
            shadow.scale.setScalar(base * (1 + Math.sin(t * 1.25) * 0.05));

            const ps = spin.scale.x;
            solids[0].c.set(0, spin.position.y - 0.1 * ps, 0); solids[0].r = 1.7 * ps;
            solids[1].c.set(-0.6 * ps, spin.position.y + 1.6 * ps, 0); solids[1].r = 0.55 * ps;

            ndc.set(s.mx, -s.my);
            ray.setFromCamera(ndc, camera);
            if (!ray.ray.intersectPlane(plane, mouse)) mouse.set(99, 99, 0);

            const k = clamp(enter * 1.2 - 0.1);
            const scl = portrait ? 0.8 : 1;
            const damp = Math.exp(-dt * 3.2);
            const home = Math.exp(-dt * 0.9);
            for (const o of orbit) {
              const a = o.a + t * o.sp;
              const rad = o.rad * (portrait ? 0.62 : 1) * (0.4 + 0.6 * k) * (1 + exit * 1.6);
              o.vel.multiplyScalar(damp);
              o.off.addScaledVector(o.vel, dt).multiplyScalar(home);
              o.pos.set(Math.cos(a) * rad, (o.y + Math.sin(t * 0.9 + o.ph) * 0.18) * (portrait ? 1.35 : 1) + exit * 2, Math.sin(a) * rad * 0.55 - 0.4).add(o.off);
              o.cr = o.r0 * o.s * k * scl;
            }
            if (k > 0.2 && exit < 0.6) {
              for (let pass = 0; pass < 2; pass++) {
                for (let i = 0; i < orbit.length; i++) {
                  const A = orbit[i];
                  for (let j = i + 1; j < orbit.length; j++) {
                    const B = orbit[j];
                    tmp.subVectors(A.pos, B.pos);
                    const dd = tmp.length(), min = A.cr + B.cr;
                    if (dd < min && dd > 1e-4) {
                      tmp.divideScalar(dd);
                      const depth = (min - dd) * 0.5;
                      push(A, tmp.x, tmp.y, tmp.z, depth, 7); push(B, -tmp.x, -tmp.y, -tmp.z, depth, 7);
                      A.pos.addScaledVector(tmp, depth); B.pos.addScaledVector(tmp, -depth);
                    }
                  }
                  for (const so of solids) {
                    tmp.subVectors(A.pos, so.c);
                    const dd = tmp.length(), min = A.cr + so.r;
                    if (dd < min && dd > 1e-4) { tmp.divideScalar(dd); push(A, tmp.x, tmp.y, tmp.z, min - dd, 9); A.pos.addScaledVector(tmp, min - dd); }
                  }
                  if (pass === 0) {
                    tmp.subVectors(A.pos, mouse); tmp.z = 0;
                    const dd = tmp.length(), min = A.cr + 0.55;
                    if (dd < min && dd > 1e-4) { tmp.divideScalar(dd); push(A, tmp.x, tmp.y, 0, (min - dd) * 0.6, 14); }
                  }
                }
              }
            }
            for (const o of orbit) {
              o.g.position.copy(o.pos);
              o.g.rotation.x += o.rot.x * dt; o.g.rotation.y += o.rot.y * dt; o.g.rotation.z += o.rot.z * dt;
              o.rot.lerp(o.rot0, 1 - Math.exp(-dt * 0.6));
              o.g.scale.setScalar(Math.max(0.001, o.s * k * scl));
            }

            renderer.render(scene, camera);

            if (dt > 0.034) slow++; else slow = Math.max(0, slow - 1);
            if (slow > 40 && dpr > 1) { dpr = Math.max(1, dpr - 0.5); renderer.setPixelRatio(dpr); resize(); slow = 0; }
          }

          return { resize, render };
        }

        return { createStage };
        })();
        const __m_pool = (() => {
        /* PLOUF — pool floor backdrop. One fullscreen fragment shader on its own small canvas (rendered at ~half res):
         *   - 64 px pool tiles whose grout lines wobble with the water,
         *   - moving caustic light (iterated-sine "tileable water caustic" idea),
         *   - up to 4 click ripples (expanding rings that also bend the tiles).
         * Returns { resize(), render(t), ripple(x, y) } — x/y in CSS px relative to the canvas. Throws if WebGL is missing. */


        const frag = /* glsl */`
        precision highp float;
        uniform float uTime;
        uniform vec2 uRes;      // canvas size in CSS px
        uniform vec4 uRip[4];   // xy = centre (CSS px, y down), z = start time, w = 1 if live
        uniform vec3 uDeep, uPool, uTile, uLight;
        varying vec2 vUv;

        float caustic(vec2 uv, float t) {
          vec2 p = mod(uv * 6.28318, 6.28318) - 250.0;
          vec2 i = p; float c = 1.0; float inten = 0.005;
          for (int n = 0; n < 5; n++) {
            float tt = t * (1.0 - (3.5 / float(n + 1)));
            i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
            c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
          }
          c /= 5.0; c = 1.17 - pow(c, 1.4);
          return clamp(pow(abs(c), 8.0), 0.0, 1.0);
        }

        void main() {
          vec2 px = vec2(vUv.x, 1.0 - vUv.y) * uRes;   // CSS px, y down
          float t = uTime;

          // click ripples: ring height + radial push
          float ring = 0.0; vec2 bend = vec2(0.0);
          for (int k = 0; k < 4; k++) {
            if (uRip[k].w < 0.5) continue;
            float age = t - uRip[k].z;
            if (age < 0.0 || age > 3.0) continue;
            vec2 d = px - uRip[k].xy; float r = length(d);
            float front = (r - age * 420.0) / 26.0;
            float h = exp(-front * front) * exp(-age * 1.3);
            ring += h;
            bend += (r > 0.0 ? d / r : vec2(0.0)) * h * 10.0;
          }

          // water wobble on the tile grid
          vec2 q = px + vec2(sin(px.y * 0.018 + t * 1.1), cos(px.x * 0.016 - t * 0.9)) * 3.5 + bend;
          vec2 g = abs(fract(q / 64.0) - 0.5) * 64.0;              // distance to tile centre
          float grout = smoothstep(29.2, 31.2, max(g.x, g.y));      // 1 on the grout lines

          // depth gradient: lighter near the top (shallow end), deeper at the bottom
          float y = vUv.y;
          vec3 col = mix(uDeep, uPool, smoothstep(0.0, 0.85, y));
          col = mix(col, uTile, grout * 0.38);

          // caustics: two scales, drift slowly
          vec2 cu = px / 340.0 + vec2(t * 0.02, -t * 0.015) + bend / 340.0;
          float c = caustic(cu, t * 0.45) * 0.75 + caustic(cu * 1.7 + 3.1, t * 0.38) * 0.35;
          col += uLight * c * (0.24 + 0.14 * y);
          col += uLight * ring * 0.35;

          gl_FragColor = vec4(col, 1.0);
        }`;

        function createPool(canvas) {
          const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'low-power' });
          if (!renderer.getContext()) throw new Error('no webgl');
          renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // colours below are already sRGB
          const coarse = matchMedia('(pointer: coarse)').matches;
          renderer.setPixelRatio(coarse ? 0.45 : 0.55);

          const hex = (h) => new THREE.Color().setHex(parseInt(h.slice(1), 16), THREE.LinearSRGBColorSpace);
          const css = getComputedStyle(document.documentElement);
          const v = (n, d) => (css.getPropertyValue(n).trim() || d);
          const uniforms = {
            uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
            uRip: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, -9, 0)) },
            uDeep: { value: hex('#05070A') }, uPool: { value: hex(v('--pool', '#0B0D11')) },
            uTile: { value: hex('#14171E') }, uLight: { value: hex('#F59E0B') },
          };
          const scene = new THREE.Scene();
          const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
          scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
            uniforms, fragmentShader: frag,
            vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            depthTest: false, depthWrite: false,
          })));

          function resize() {
            const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
            renderer.setSize(w, h, false);
            uniforms.uRes.value.set(w, h);
          }
          resize();
          let slot = 0;
          return {
            resize,
            render(t) { uniforms.uTime.value = t; renderer.render(scene, cam); },
            ripple(x, y) { uniforms.uRip.value[slot].set(x, y, uniforms.uTime.value, 1); slot = (slot + 1) % 4; },
          };
        }

        return { createPool };
        })();
        /* PLOUF — hero orchestration.
         *
         * First-load motion = bar-topas.ch revealIntro(), without its loader. Times are seconds from start (t0 = fonts + 3D ready):
         *   0.10  curtain: 5 panels yPercent → -101, 1.1 s, stagger .07, expo.inOut     (reference: .25)
         *   0.00  3D canvas fades in, .9 s power2.out
         *   0.40  wordmark letters rise from yPercent 120, rotation ±12° alternating, 1.3 s, stagger .06, back.out(1.6)
         *   0.55  state.hero.enter 0 → 1, 1.8 s power2.out  (gl.js: ring scales in with easeOutBack(1.4) + unwinds 4 rad)
         *   0.75  lane rope items drop from y -30, stagger .08          (all expo.out unless noted)
         *   0.80  droplet accent falls from yPercent -300, .9 s bounce.out
         *   0.85  foot (tagline) rises from y 40, stagger .12
         *   0.95  stamp spins in from scale 0 / -180°, 1.2 s back.out(1.7); top bar items drop from y -60, stagger .08
         *   1.25  scroll hint fades up
         * Scroll (hero top → hero bottom, scrubbed): title y +25vh & scale .86, pool bg rotate 6° scale 1.2,
         *   UI fades out by 45 %, state.hero.p drives the 3D exit. Top-bar badge tilts with scroll velocity.
         * Interactions: mouse shoves toys (gl.js), click anywhere in the hero = splash (toys kicked + pool ripple),
         *   badge click replays the whole entrance (curtain drops back down first), magnetic buttons, custom cursor. */
        const { createStage } = __m_gl;
        const { createPool } = __m_pool;

        const { gsap, ScrollTrigger } = window;
        const root = document.documentElement;
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const $ = (s, el = document) => el.querySelector(s);
        const $$ = (s, el = document) => [...el.querySelectorAll(s)];

        const state = (window.__plouf = { hero: { p: 0, mx: 0, my: 0, enter: 0 }, splash: null });

        /* ---------- title fit: the word fills the width, never taller than ~56 % of the hero ---------- */
        const word = $('#word'), title = $('#title'), hero = $('.hero');
        // embed-safe: the page area this hero owns (hero + band + after). Fixed chrome only shows while it's on screen.
        const ploufRoot = $('#ploufRoot'), topbar = $('#topbar');
        const inRoot = (y) => { const r = ploufRoot.getBoundingClientRect(); return y >= r.top && y <= r.bottom; };
        function fitTitle() {
          // measured untransformed (offset*), so it works mid-animation and mid-scroll.
          // Box = word + the droplet that sticks .2em above it; it must fit between the lane rope and the foot.
          word.style.fontSize = '100px';
          const w = word.offsetWidth, h = word.offsetHeight + 20; // +20 = droplet above the letters at 100px
          const W = hero.clientWidth, H = hero.clientHeight;
          const portrait = W / H < 0.85;
          const rope = $('#rope'), foot = $('#foot');
          const top = rope.offsetTop + rope.offsetHeight + (portrait ? 70 : 18);
          const bottom = portrait ? H * 0.5 : Math.min(H * 0.86, foot.offsetTop - 14);
          const k = Math.min((W * (portrait ? 0.9 : 0.86)) / w, Math.min(H * 0.56, bottom - top) / h);
          word.style.fontSize = `${(100 * k).toFixed(1)}px`;
          // centre the word+droplet box in the free band; the droplet shifts the word down by half its 20px allowance
          title.style.top = `${((top + bottom) / 2 + 10 * k).toFixed(1)}px`;
        }

        /* ---------- WebGL: 3D stage + pool backdrop (each falls back on its own) ---------- */
        let stage = null, pool = null;
        async function initGL() {
          try { pool = createPool($('#pool')); } catch (e) { pool = null; }
          try { stage = await createStage($('#gl'), state); } catch (e) { console.warn('[plouf] 3D unavailable', e); stage = null; root.classList.add('no-gl'); state.hero.enter = 1; }
        }

        /* ---------- smooth scroll ---------- */
        let lenis = null;
        function initScroll() {
          gsap.registerPlugin(ScrollTrigger);
          if (window.Lenis && !reduced) {
            lenis = new window.Lenis({ lerp: 0.1 });
            lenis.on('scroll', ScrollTrigger.update);
            gsap.ticker.add((t) => lenis.raf(t * 1000));
            gsap.ticker.lagSmoothing(0);
            lenis.stop();
          }
          if (reduced) return;
          const st = { trigger: hero, start: 'top top', end: 'bottom top', scrub: true };
          ScrollTrigger.create({ ...st, onUpdate: (s) => (state.hero.p = s.progress) });
          gsap.to(title, { y: () => innerHeight * 0.25, scale: 0.86, ease: 'none', scrollTrigger: { ...st, invalidateOnRefresh: true } });
          gsap.to($('#heroBg'), { rotate: 6, scale: 1.2, ease: 'none', scrollTrigger: st });
          gsap.to($$('#rope, #foot, #scrollHint, #stamp'), { opacity: 0, y: -40, ease: 'none', scrollTrigger: { trigger: hero, start: 'top top', end: '45% top', scrub: true } });
          $$('.ribbon-track').forEach((tr) => {
            const sp = +tr.dataset.speed || 1;
            gsap.fromTo(tr, { xPercent: sp > 0 ? -25 : 0 }, { xPercent: sp > 0 ? 0 : -25, ease: 'none', scrollTrigger: { trigger: $('.band'), start: 'top bottom', end: 'bottom top', scrub: true } });
          });
          // top-bar badge leans with scroll speed
          const badge = $('#badge');
          const rot = gsap.quickTo(badge, 'rotation', { duration: 0.6, ease: 'power3' });
          ScrollTrigger.create({ onUpdate: (s) => rot(gsap.utils.clamp(-20, 20, s.getVelocity() / 120)) });
        }

        /* ---------- the entrance ---------- */
        let intro = null;
        const letters = $$('.li');
        function playIntro() {
          if (intro) intro.kill();
          root.classList.add('is-pre');
          lenis?.stop();
          const tl = (intro = gsap.timeline({ defaults: { ease: 'expo.out' }, onComplete: () => { root.classList.remove('is-pre'); lenis?.start(); } }));
          gsap.set($('#curtain'), { display: 'flex' });
          tl.fromTo($$('#curtain span'), { yPercent: 0 }, { yPercent: -101, duration: 1.1, stagger: 0.07, ease: 'expo.inOut' }, 0.1)
            .set($('#curtain'), { display: 'none' })
            .fromTo($('#gl'), { opacity: 0 }, { opacity: 1, duration: 0.9, ease: 'power2.out' }, 0)
            .fromTo(letters, { yPercent: 120, rotation: (k) => (k % 2 ? 12 : -12) }, { yPercent: 0, rotation: 0, duration: 1.3, stagger: 0.06, ease: 'back.out(1.6)' }, 0.4)
            .fromTo(state.hero, { enter: 0 }, { enter: 1, duration: 1.8, ease: 'power2.out' }, 0.55)
            .fromTo($$('#rope > *'), { y: -30, opacity: 0 }, { y: 0, opacity: 1, stagger: 0.08, duration: 0.9 }, 0.75)
            .fromTo($('#drop'), { yPercent: -300, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.9, ease: 'bounce.out' }, 0.8)
            .fromTo($$('#foot > *'), { y: 40, opacity: 0 }, { y: 0, opacity: 1, stagger: 0.12, duration: 1 }, 0.85)
            .fromTo($('#stamp'), { scale: 0, rotation: -180 }, { scale: 1, rotation: 0, duration: 1.2, ease: 'back.out(1.7)' }, 0.95)
            .fromTo($$('#topbar > *'), { y: -60, opacity: 0 }, { y: 0, opacity: 1, stagger: 0.08, duration: 0.9 }, 0.95)
            .fromTo($('#scrollHint'), { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.8 }, 1.25);
          return tl;
        }

        /* Badge = replay: scroll home, curtain drops back down, then the entrance runs again. */
        function replay() {
          if (reduced) return;
          if (intro) intro.kill();
          // back to the hero's own top, only if the page is past it
          const top = ploufRoot.getBoundingClientRect().top;
          if (top < 0) lenis ? lenis.scrollTo(scrollY + top, { immediate: true, force: true }) : scrollTo(0, scrollY + top);
          gsap.set($('#curtain'), { display: 'flex' });
          gsap.fromTo($$('#curtain span'), { yPercent: 101 }, { yPercent: 0, duration: 0.6, stagger: 0.05, ease: 'expo.in', onComplete: () => { if (stage) state.hero.enter = 0; playIntro(); } });
          intro = null;
        }

        function showStatic() {
          gsap.set($('#curtain'), { display: 'none' });
          gsap.set($('#gl'), { opacity: 1 });
          state.hero.enter = 1;
          root.classList.remove('is-pre');
        }

        /* ---------- pointer: 3D look, cursor, splash, magnets ---------- */
        function initPointer() {
          addEventListener('pointermove', (e) => {
            state.hero.mx = (e.clientX / innerWidth) * 2 - 1;
            state.hero.my = (e.clientY / innerHeight) * 2 - 1;
          }, { passive: true });

          let sid = 0;
          hero.addEventListener('pointerdown', (e) => {
            if (e.target.closest('a, button')) return;
            const vr = $('#view').getBoundingClientRect();
            state.hero.mx = ((e.clientX - vr.left) / vr.width) * 2 - 1;
            state.hero.my = ((e.clientY - vr.top) / vr.height) * 2 - 1;
            state.splash = { id: ++sid, x: state.hero.mx, y: state.hero.my };
            if (pool) { const pr = $('#pool').getBoundingClientRect(); pool.ripple(e.clientX - pr.left, e.clientY - pr.top); }
          });

          $('#badge').addEventListener('click', (e) => { e.preventDefault(); replay(); });
          $('.pass').addEventListener('click', (e) => e.preventDefault());

          const fine = matchMedia('(pointer: fine) and (hover: hover)').matches;
          if (!fine || reduced) return;
          root.classList.add('has-cursor');
          const cur = $('#cursor'), lab = $('#cursorLab');
          const qx = gsap.quickTo(cur, 'x', { duration: 0.35, ease: 'power3' });
          const qy = gsap.quickTo(cur, 'y', { duration: 0.35, ease: 'power3' });
          gsap.set(cur, { x: innerWidth / 2, y: innerHeight / 2 });
          addEventListener('pointermove', (e) => { cur.classList.toggle('is-on', inRoot(e.clientY)); qx(e.clientX); qy(e.clientY); });
          document.addEventListener('pointerleave', () => cur.classList.remove('is-on'));
          addEventListener('pointerdown', () => cur.classList.add('is-down'));
          addEventListener('pointerup', () => cur.classList.remove('is-down'));
          document.addEventListener('pointerover', (e) => {
            const link = e.target.closest('a, button');
            const view = !link && e.target.closest('.hero');
            cur.classList.toggle('is-hover', !!link);
            cur.classList.toggle('is-splash', !!view);
            lab.textContent = link ? link.dataset.cursor || 'go' : view ? 'click to splash' : '';
          });
          $$('.pass, #badge').forEach((el) => {
            const mx = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'power3' });
            const my = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'power3' });
            el.addEventListener('pointermove', (e) => { const r = el.getBoundingClientRect(); mx((e.clientX - (r.left + r.width / 2)) * 0.28); my((e.clientY - (r.top + r.height / 2)) * 0.32); });
            el.addEventListener('pointerleave', () => gsap.to(el, { x: 0, y: 0, duration: 0.9, ease: 'elastic.out(1, 0.4)' }));
          });
        }

        /* ---------- status pill: the water temperature drifts a little ---------- */
        function initReadout() {
          const top = $('#statusTemp');
          let temp = 24.6;
          setInterval(() => { temp = Math.round(gsap.utils.clamp(24.1, 25.2, temp + (Math.random() - 0.5) * 0.2) * 10) / 10; top.textContent = temp.toFixed(1); }, 3200);
        }

        /* ---------- render loop (stops drawing once the hero has scrolled away) ---------- */
        function initLoop() {
          let last = performance.now() / 1000, t = 0;
          gsap.ticker.add(() => {
            const now = performance.now() / 1000;
            const dt = Math.min(0.05, now - last); last = now;
            t += reduced ? 0 : dt;
            const rr = ploufRoot.getBoundingClientRect();
            topbar.style.visibility = rr.top < 80 && rr.bottom > 60 ? 'visible' : 'hidden';
            if (state.hero.p >= 0.999) return;
            stage?.render(reduced ? 0.016 : dt, reduced ? 2 : t);
            pool?.render(reduced ? 4 : t);
          });
          let rz = 0;
          addEventListener('resize', () => {
            fitTitle(); stage?.resize(); pool?.resize();
            clearTimeout(rz); rz = setTimeout(() => ScrollTrigger.refresh(), 200);
          });
        }

        async function boot() {
          const fonts = Promise.race([document.fonts?.ready || Promise.resolve(), new Promise((r) => setTimeout(r, 3000))]);
          await fonts;
          fitTitle();
          await initGL();
          initScroll();
          initPointer();
          initReadout();
          initLoop();
          ScrollTrigger.refresh();
          // two calm frames so the first animated frame isn't a shader-compile hitch
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          if (reduced) showStatic(); else playIntro();
        }
        boot();
      }
  ]
  modules.forEach((m) => m().catch((e) => console.error('[PoolHeaderPlouf] ' + ((e && e.stack) || e))))

  return () => {
    alive = false
    timers.forEach((id) => { G.clearTimeout(id); G.clearInterval(id) })
    cleanups.forEach((f) => f())
    rootEl.querySelectorAll('canvas').forEach((c) => {
      try { (c.getContext('webgl2') || c.getContext('webgl'))?.getExtension('WEBGL_lose_context')?.loseContext() } catch (_) {}
    })
  }
}
