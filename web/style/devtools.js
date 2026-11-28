// Dev helpers for screenshots and the performance pass (not loaded by the page; paste into the console or
// run via the browser tooling). seek(t) jumps the shared race clock with the scrub bar; measure() samples fps
// and draw calls from the live renderer.
window.__dev = {
  async seek(t) {
    const s = document.getElementById('scrub');
    for (let k = 0; k < 4; k++) {                       // the scrub mapping isn't linear in time, so converge
      const now = parseRaceTime(); if (Math.abs(now - t) < 0.3) break;
      const cur = +s.value || 1; s.value = now > 0 ? cur * t / now : t / 1430 * 1000; s.dispatchEvent(new Event('input'));
      await new Promise(r => setTimeout(r, 300));
    }
    document.getElementById('view3d').scrollIntoView({ block: 'center' });
    return parseRaceTime();
  },
  async measure(ms = 4000) {
    const { renderer, scene } = window.V3D; let frames = 0, calls = 0, tris = 0, worst = 0, last = performance.now();
    await new Promise(done => { const t0 = performance.now(); (function tick() {
      const now = performance.now(); worst = Math.max(worst, now - last); last = now; frames++;
      calls = Math.max(calls, renderer.info.render.calls); tris = Math.max(tris, renderer.info.render.triangles);
      if (now - t0 < ms) requestAnimationFrame(tick); else done(); })(); });
    let meshes = 0; scene.traverse(o => { if (o.isMesh || o.isSprite) meshes++; });
    const c = renderer.domElement;
    return { fps: +(frames / (ms / 1000)).toFixed(1), worstFrameMs: +worst.toFixed(1), drawCalls: calls, triangles: tris,
      meshes, programs: renderer.info.programs?.length, canvas: `${c.width}x${c.height}` };
  },
};
function parseRaceTime() {
  const m = document.body.innerText.match(/Race time (\d+):(\d+(?:\.\d+)?)/); return m ? +m[1] * 60 + +m[2] : 0;
}
