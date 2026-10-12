import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchors, buildSim, kickoff, stepMovement, applyEvent, RUN, PX, PY, type FP, type Sim } from './fieldSim.ts';

// Реальные коды слотов из схем (именно LCB/RCM/LST раньше падали в центр поля).
const F442 = ['GK', 'LB', 'LCB', 'RCB', 'RB', 'LM', 'LCM', 'RCM', 'RM', 'LST', 'RST'];
const F433 = ['GK', 'LB', 'LCB', 'RCB', 'RB', 'CDM', 'LCM', 'RCM', 'LW', 'ST', 'RW'];
const team = (pre: string, codes: string[]): FP[] => codes.map((pos, i) => ({ id: `${pre}${i}`, name: `Игрок ${pre}${i}`, pos }));
function rngOf(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot((ax - bx) * PX, (ay - by) * PY);

function run(seed: number, seconds: number, fps: number, onFrame?: (s: Sim, dt: number, prev: Map<string, [number, number]>) => void) {
  const s = buildSim(team('h', F442), team('a', F433), true, null);
  kickoff(s, 'home');
  const ctx = { speed: 1, homeRight: true, rng: rngOf(seed) };
  const dt = 1 / fps;
  for (let f = 0; f < seconds * fps; f++) {
    const prev = new Map([...s.home, ...s.away].map((p) => [p.id, [p.x, p.y] as [number, number]]));
    stepMovement(s, dt, ctx);
    onFrame?.(s, dt, prev);
  }
  return s;
}

test('якоря: все коды слотов на своих местах, игроки не стоят друг на друге', () => {
  for (const codes of [F442, F433]) {
    const a = anchors(team('x', codes), true);
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
      assert.ok(dist(a[i].bx, a[i].by, a[j].bx, a[j].by) >= 40, `${codes[i]} и ${codes[j]} слишком близко`);
    }
    const lcb = a.find((p) => p.pos === 'LCB')!;
    assert.ok(lcb.bx < 0.3, 'центральный защитник в своей половине, а не в центре поля');
    assert.equal(lcb.group, 'DEF');
  }
  // Левый защитник — на левом фланге по ходу атаки: у атакующих вправо сверху, у атакующих влево снизу.
  const right = anchors(team('r', F442), true).find((p) => p.pos === 'LB')!;
  const left = anchors(team('l', F442), false).find((p) => p.pos === 'LB')!;
  assert.ok(right.by < 0.5 && left.by > 0.5);
});

test('мячом владеет ровно один полевой игрок; вратарь мяч не водит', () => {
  for (const seed of [1, 7, 42, 99]) {
    run(seed, 40, 60, (s) => {
      const holder = s[s.poss].find((p) => p.id === s.carrierId);
      assert.ok(holder, 'у мяча есть владелец');
      assert.notEqual(holder!.group, 'GK');
    });
  }
});

test('мяч у ног владельца, а не в стороне', () => {
  run(5, 40, 60, (s) => {
    if (s.ball.mode !== 'carry') return;
    const h = s[s.poss].find((p) => p.id === s.carrierId)!;
    assert.ok(dist(s.ball.x, s.ball.y, h.x, h.y) <= 25);
  });
});

test('у мяча одна фишка: чужие игроки почти никогда не налезают на мяч', () => {
  let frames = 0, crowded = 0;
  for (const seed of [3, 11, 27]) {
    run(seed, 40, 60, (s) => {
      if (s.ball.mode !== 'carry') return;
      frames++;
      const others = [...s.home, ...s.away].filter((p) => p.id !== s.carrierId && dist(p.x, p.y, s.ball.x, s.ball.y) < 30);
      if (others.length > 0) crowded++;
    });
  }
  assert.ok(crowded / frames < 0.03, `кадров с толпой у мяча: ${(crowded / frames * 100).toFixed(1)}%`);
});

test('игроки не слипаются', () => {
  let frames = 0, overlap = 0;
  run(8, 40, 60, (s) => {
    frames++;
    const all = [...s.home, ...s.away];
    let hit = false;
    for (let i = 0; i < all.length && !hit; i++) for (let j = i + 1; j < all.length; j++) {
      if (dist(all[i].x, all[i].y, all[j].x, all[j].y) < 30) { hit = true; break; }
    }
    if (hit) overlap++;
  });
  assert.ok(overlap / frames < 0.05, `кадров со слипанием: ${(overlap / frames * 100).toFixed(1)}%`);
});

test('скорость бега ограничена и не зависит от частоты кадров', () => {
  for (const fps of [30, 60, 144]) {
    run(13, 10, fps, (s, dt, prev) => {
      for (const p of [...s.home, ...s.away]) {
        const [px, py] = prev.get(p.id)!;
        assert.ok(Math.hypot(p.x - px, p.y - py) <= RUN * 1.35 * dt + 1e-9, `игрок рванул быстрее лимита при ${fps} fps`);
      }
    });
  }
  // Одинаковый сценарий при 60 и 144 fps приводит к близкой картине.
  const a = run(21, 3, 60), b = run(21, 3, 144);
  const da = [...a.home, ...a.away], db = [...b.home, ...b.away];
  const meanShift = da.reduce((sum, p, i) => sum + dist(p.x, p.y, db[i].x, db[i].y), 0) / da.length;
  assert.ok(meanShift < 25, `картина расходится между 60 и 144 fps: ${meanShift.toFixed(1)} px`);
});

function fresh(seed = 4) {
  const s = buildSim(team('h', F442), team('a', F433), true, null);
  kickoff(s, 'home');
  return { s, ctx: { speed: 1, homeRight: true, rng: rngOf(seed) } };
}
const flyUntilDone = (s: Sim, ctx: { speed: number; homeRight: boolean; rng: () => number }) => {
  for (let f = 0; f < 300 && s.ball.mode === 'shot'; f++) stepMovement(s, 1 / 60, ctx);
};

test('сейв: мяч летит в створ, после — владение у обороняющейся команды', () => {
  const { s, ctx } = fresh();
  assert.equal(applyEvent(s, 'SAVE', 'home', null, ctx), true);
  assert.equal(s.ball.mode, 'shot');
  assert.ok(s.ball.ty > 0.44 && s.ball.ty < 0.56, 'удар в створ');
  flyUntilDone(s, ctx);
  assert.equal(s.ball.mode, 'carry');
  assert.equal(s.poss, 'away', 'мяч у соперника (вратарь/оборона)');
});

test('удар мимо: мяч летит мимо ворот, затем удар от ворот соперника', () => {
  const { s, ctx } = fresh(9);
  applyEvent(s, 'SHOT', 'home', null, ctx);
  assert.ok(s.ball.ty < 0.4 || s.ball.ty > 0.6, 'мимо створа');
  flyUntilDone(s, ctx);
  assert.equal(s.poss, 'away');
  assert.ok(s.ball.x > 0.8, 'удар от своих ворот (home атакует вправо, away защищает правые)');
});

test('угловой: мяч у флажка атакующей стороны, подаёт атакующий', () => {
  const { s, ctx } = fresh();
  applyEvent(s, 'CORNER', 'home', null, ctx);
  assert.ok(s.ball.x > 0.95 && (s.ball.y < 0.05 || s.ball.y > 0.95));
  assert.equal(s.poss, 'home');
  assert.ok(s.home.some((p) => p.id === s.carrierId));
});

test('фол и офсайд: мяч переходит сопернику', () => {
  for (const t of ['FOUL', 'OFFSIDE']) {
    const { s, ctx } = fresh();
    applyEvent(s, t, 'home', null, ctx);
    assert.equal(s.poss, 'away');
    assert.ok(s.away.some((p) => p.id === s.carrierId && p.group !== 'GK'));
  }
});
