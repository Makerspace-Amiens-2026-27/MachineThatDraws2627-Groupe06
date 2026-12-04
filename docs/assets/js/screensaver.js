/* À placer dans : assets/js/screensaver.js
   Écrans de veille Windows : « Tuyaux 3D » et « Labyrinthe 3D ».
   Chargé à la demande par xp-mode.js. Utilise three.js (chargé depuis cdnjs, avec repli sur jsDelivr).
   API : XPSaver.start('pipes' | 'maze' | 'flower', onExit) ; XPSaver.stop() ; XPSaver.running() */
(function () {
  'use strict';
  if (window.XPSaver) return;

  var THREE_SRC = [
    'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
    'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js'
  ];
  var threeQueue = null;
  function loadThree(cb, fail) {
    if (window.THREE) { cb(); return; }
    if (threeQueue) { threeQueue.push([cb, fail]); return; }
    threeQueue = [[cb, fail]];
    var i = 0;
    (function next() {
      if (i >= THREE_SRC.length) { var q = threeQueue; threeQueue = null; q.forEach(function (p) { if (p[1]) p[1](); }); return; }
      var s = document.createElement('script');
      s.src = THREE_SRC[i++];
      s.onload = function () { var q = threeQueue; threeQueue = null; q.forEach(function (p) { p[0](); }); };
      s.onerror = next;
      document.head.appendChild(s);
    })();
  }

  var cur = null;     // économiseur en cours

  function stop() {
    if (!cur) return;
    var c = cur; cur = null;
    c.dead = true;
    cancelAnimationFrame(c.raf);
    ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'contextmenu'].forEach(function (ev) { window.removeEventListener(ev, c.onInput, true); });
    window.removeEventListener('resize', c.onResize);
    try { if (c.scene) c.scene.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); } catch (e) {}
    try { c.renderer.dispose(); } catch (e) {}
    if (c.root.parentNode) c.root.parentNode.removeChild(c.root);
    if (c.onExit) { try { c.onExit(); } catch (e) {} }
  }

  function start(type, onExit) {
    if (cur) return;
    var c = cur = { dead: false, onExit: onExit, t0: Date.now(), mx: null, my: null };

    var root = c.root = document.createElement('div');
    root.id = 'xp-saver';
    root.style.cssText = 'position:fixed;inset:0;z-index:90000000;background:#000;cursor:none;overflow:hidden;';
    (document.getElementById('xp-desktop-environment') || document.body).appendChild(root);   // dans l'environnement XP (le reste du site est masqué)

    c.onInput = function (e) {
      if (Date.now() - c.t0 < 500) return;           // on laisse passer les événements qui ont déclenché le lancement
      if (e.type === 'mousemove') {
        if (c.mx === null) { c.mx = e.clientX; c.my = e.clientY; return; }
        if (Math.abs(e.clientX - c.mx) + Math.abs(e.clientY - c.my) < 6) return;
      }
      e.stopPropagation();
      if (e.type !== 'mousemove') e.preventDefault();
      stop();
    };
    ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'contextmenu'].forEach(function (ev) { window.addEventListener(ev, c.onInput, true); });

    loadThree(function () {
      if (c.dead) return;
      try { build(c, type); } catch (err) { console.error(err); stop(); }
    }, function () { stop(); });
  }

  function build(c, type) {
    var T = window.THREE;
    var W = window.innerWidth, H = window.innerHeight;
    var renderer = c.renderer = new T.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W, H);
    renderer.setClearColor(0x000000, 1);
    c.root.appendChild(renderer.domElement);
    var scene = c.scene = new T.Scene();
    var camera = new T.PerspectiveCamera(60, W / H, 0.05, 200);
    c.onResize = function () {
      W = window.innerWidth; H = window.innerHeight;
      renderer.setSize(W, H); camera.aspect = W / H; camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', c.onResize);

    var tick = (type === 'maze' ? mazeScene : type === 'flower' ? flowerScene : pipesScene)(T, scene, camera);
    var last = performance.now();
    (function loop(now) {
      if (c.dead) return;
      var dt = Math.min(0.1, (now - last) / 1000); last = now;
      tick(dt);
      renderer.render(scene, camera);
      c.raf = requestAnimationFrame(loop);
    })(last);
  }

  /* ============================== TUYAUX 3D ============================== */
  function pipesScene(T, scene, camera) {
    var N = 15, S = 1, R = 0.17, RJ = 0.245, GROW = 0.2, MAXPIPES = 8, MAXMESH = 1700;
    var COLORS = [0xff2a2a, 0x2ee62e, 0xe8d800, 0xf2e8e8, 0x2a6bff, 0x00d6d6, 0xff7a00, 0xd23cff];
    scene.add(new T.AmbientLight(0xffffff, 0.3));
    var l1 = new T.DirectionalLight(0xffffff, 0.95); l1.position.set(3, 6, 4); scene.add(l1);
    var l2 = new T.DirectionalLight(0xffffff, 0.4); l2.position.set(-4, -2, -3); scene.add(l2);
    var lamp = new T.PointLight(0xffffff, 0.6, 12); scene.add(lamp);        // lumière qui suit la caméra

    var group = new T.Group(); scene.add(group);
    var DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    var cylGeo = new T.CylinderGeometry(R, R, S, 18, 1, true), sphGeo = new T.SphereGeometry(RJ, 22, 16);
    var up = new T.Vector3(0, 1, 0);
    var occ, pipes, meshCount, mats = [];
    COLORS.forEach(function (c) { mats.push(new T.MeshPhongMaterial({ color: c, specular: 0xffffff, shininess: 100, side: T.DoubleSide })); });

    function key(x, y, z) { return x + ',' + y + ',' + z; }
    function world(g) { return new T.Vector3((g[0] - (N - 1) / 2) * S, (g[1] - (N - 1) / 2) * S, (g[2] - (N - 1) / 2) * S); }
    function clearAll() {
      for (var i = group.children.length - 1; i >= 0; i--) group.remove(group.children[i]);
      occ = {}; pipes = []; meshCount = 0;
    }
    function addSphere(p, mat) { var m = new T.Mesh(sphGeo, mat); m.position.copy(p); group.add(m); meshCount++; }
    function newPipe() {
      var tries = 0, g;
      do { g = [rnd(N), rnd(N), rnd(N)]; } while (occ[key(g[0], g[1], g[2])] && ++tries < 60);
      if (occ[key(g[0], g[1], g[2])]) return null;
      occ[key(g[0], g[1], g[2])] = 1;
      var p = { g: g, dir: DIRS[rnd(6)], len: 0, max: 30 + rnd(70), anim: null, mat: mats[rnd(mats.length)], dead: false };
      addSphere(world(g), p.mat);
      return p;
    }
    function nextDir(p) {
      var opts = [], i, d;
      if (Math.random() < 0.72) opts.push(p.dir);
      var order = [0, 1, 2, 3, 4, 5].sort(function () { return Math.random() - 0.5; });
      for (i = 0; i < 6; i++) opts.push(DIRS[order[i]]);
      for (i = 0; i < opts.length; i++) {
        d = opts[i];
        if (p.len > 0 && d[0] === -p.dir[0] && d[1] === -p.dir[1] && d[2] === -p.dir[2]) continue;
        var x = p.g[0] + d[0], y = p.g[1] + d[1], z = p.g[2] + d[2];
        if (x < 0 || y < 0 || z < 0 || x >= N || y >= N || z >= N || occ[key(x, y, z)]) continue;
        return d;
      }
      return null;
    }
    function startSegment(p) {
      var d = nextDir(p);
      if (!d) { addSphere(world(p.g), p.mat); p.dead = true; return; }
      if (d !== p.dir && p.len > 0) addSphere(world(p.g), p.mat);        // rotule à chaque coude
      p.dir = d;
      var a = world(p.g);
      p.g = [p.g[0] + d[0], p.g[1] + d[1], p.g[2] + d[2]];
      occ[key(p.g[0], p.g[1], p.g[2])] = 1;
      var m = new T.Mesh(cylGeo, p.mat);
      m.quaternion.setFromUnitVectors(up, new T.Vector3(d[0], d[1], d[2]));
      m.scale.y = 0.001; group.add(m); meshCount++;
      p.anim = { mesh: m, from: a, d: new T.Vector3(d[0], d[1], d[2]), t: 0 };
      p.len++;
    }

    clearAll();
    var time = Math.random() * 100, wait = 0, tmp = new T.Vector3(), look = new T.Vector3();
    return function (dt) {
      time += dt;
      // Caméra : elle se promène à l'intérieur du nuage de tuyaux
      var cx = Math.sin(time * 0.05) * 3.2, cy = Math.sin(time * 0.08 + 1) * 2.4, cz = Math.cos(time * 0.04) * 3.2;
      camera.position.set(cx, cy, cz);
      var a = time * 0.07;
      look.set(cx + Math.cos(a) * 6, cy + Math.sin(a * 0.7) * 2, cz + Math.sin(a) * 6);
      camera.lookAt(look);
      lamp.position.copy(camera.position);

      if (wait > 0) { wait -= dt; return; }
      if (meshCount > MAXMESH) { wait = 1.0; clearAll(); return; }
      var i, p;
      for (i = pipes.length - 1; i >= 0; i--) if (pipes[i].dead) pipes.splice(i, 1);
      while (pipes.length < MAXPIPES) { p = newPipe(); if (!p) break; pipes.push(p); }
      if (!pipes.length) { wait = 1.0; clearAll(); return; }
      for (i = 0; i < pipes.length; i++) {
        p = pipes[i];
        if (p.anim) {
          p.anim.t += dt / GROW;
          var g = Math.min(1, p.anim.t);
          p.anim.mesh.scale.y = Math.max(0.001, g);
          p.anim.mesh.position.copy(p.anim.from).addScaledVector(p.anim.d, S * g / 2);
          if (g >= 1) p.anim = null;
        } else if (p.len >= p.max) { addSphere(world(p.g), p.mat); p.dead = true; }
        else startSegment(p);
      }
    };
  }
  function rnd(n) { return Math.floor(Math.random() * n); }

  /* ============================== LABYRINTHE 3D ============================== */
  function canvasTex(T, w, h, draw, rx, ry) {
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    draw(cv.getContext('2d'), w, h);
    var t = new T.CanvasTexture(cv);
    t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx || 1, ry || 1);
    if (t.anisotropy !== undefined) t.anisotropy = 4;
    return t;
  }
  function noise(ctx, w, h, amt) {
    var id = ctx.getImageData(0, 0, w, h), d = id.data;
    for (var i = 0; i < d.length; i += 4) { var n = (Math.random() - 0.5) * amt; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    ctx.putImageData(id, 0, 0);
  }

  // Petit rat en formes simples (il regarde vers +Z)
  function makeRat(T) {
    var g = new T.Group(), gray = new T.MeshPhongMaterial({ color: 0x8a8a92, shininess: 20 }), pink = new T.MeshPhongMaterial({ color: 0xf0a0b0 });
    var dark = new T.MeshBasicMaterial({ color: 0x000000 });
    function add(geo, mat, x, y, z, sx, sy, sz) { var m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); g.add(m); return m; }
    var sph = new T.SphereGeometry(1, 14, 10), cone = new T.ConeGeometry(1, 1, 10);
    add(sph, gray, 0, 0.09, 0, 0.085, 0.075, 0.17);                     // corps
    add(sph, gray, 0, 0.1, 0.19, 0.06, 0.055, 0.075);                    // tête
    var nose = add(cone, pink, 0, 0.095, 0.29, 0.03, 0.09, 0.03); nose.rotation.x = Math.PI / 2;   // museau
    add(sph, pink, 0, 0.095, 0.335, 0.018, 0.018, 0.018);
    add(sph, pink, -0.05, 0.16, 0.16, 0.035, 0.04, 0.012);               // oreilles
    add(sph, pink, 0.05, 0.16, 0.16, 0.035, 0.04, 0.012);
    add(sph, dark, -0.035, 0.12, 0.25, 0.012, 0.012, 0.012);             // yeux
    add(sph, dark, 0.035, 0.12, 0.25, 0.012, 0.012, 0.012);
    var tail = add(cone, pink, 0, 0.07, -0.34, 0.012, 0.32, 0.012); tail.rotation.x = -Math.PI / 2;   // queue
    g.userData.tail = tail;
    g.scale.setScalar(1.3);
    return g;
  }

  function mazeScene(T, scene, camera) {
    var CW = 13, CH = 13, GW = CW * 2 + 1, GH = CH * 2 + 1;   // cellules / grille (murs inclus)
    var grid = [], x, y;
    for (y = 0; y < GH; y++) { grid.push([]); for (x = 0; x < GW; x++) grid[y].push(1); }
    var st = [[1, 1]]; grid[1][1] = 0;
    while (st.length) {
      var p = st[st.length - 1], nb = [];
      [[2, 0], [-2, 0], [0, 2], [0, -2]].forEach(function (d) {
        var nx = p[0] + d[0], ny = p[1] + d[1];
        if (nx > 0 && ny > 0 && nx < GW - 1 && ny < GH - 1 && grid[ny][nx]) nb.push([nx, ny, d]);
      });
      if (!nb.length) { st.pop(); continue; }
      var q = nb[rnd(nb.length)];
      grid[p[1] + q[2][1] / 2][p[0] + q[2][0] / 2] = 0; grid[q[1]][q[0]] = 0;
      st.push([q[0], q[1]]);
    }
    for (var k = 0; k < 18; k++) { var rx = 2 + rnd(GW - 4), ry = 2 + rnd(GH - 4); if (grid[ry][rx] && ((rx & 1) !== (ry & 1))) grid[ry][rx] = 0; }

    var brick = canvasTex(T, 128, 128, function (ctx, w, h) {
      ctx.fillStyle = '#4a2a1c'; ctx.fillRect(0, 0, w, h);
      var rows = 8, bh = h / rows, bw = w / 2;
      for (var r = 0; r < rows; r++) for (var cx = -1; cx < 3; cx++) {
        var ox = (r % 2) * (bw / 2), bx = cx * bw - ox, sh = 120 + rnd(60);
        ctx.fillStyle = 'rgb(' + sh + ',' + (sh * 0.42 | 0) + ',' + (sh * 0.3 | 0) + ')';
        ctx.fillRect(bx + 2, r * bh + 2, bw - 4, bh - 4);
      }
      noise(ctx, w, h, 30);
    });
    var floor = canvasTex(T, 128, 128, function (ctx, w, h) {
      ctx.fillStyle = '#7a7a7a'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#6a6a6a'; ctx.fillRect(0, 0, w / 2, h / 2); ctx.fillRect(w / 2, h / 2, w / 2, h / 2);
      ctx.strokeStyle = '#555'; ctx.strokeRect(0, 0, w, h); noise(ctx, w, h, 26);
    }, GW, GH);
    var ceil = canvasTex(T, 64, 64, function (ctx, w, h) { ctx.fillStyle = '#243a6b'; ctx.fillRect(0, 0, w, h); noise(ctx, w, h, 20); }, GW / 2, GH / 2);

    // Murs : une seule géométrie, uniquement les faces visibles (fluide même sur petite machine)
    var pos = [], nor = [], uv = [], idx = [];
    function quad(x0, z0, x1, z1, nx, nz) {
      var i = pos.length / 3;
      pos.push(x0, 0, z0, x1, 0, z1, x1, 1, z1, x0, 1, z0);
      for (var j = 0; j < 4; j++) nor.push(nx, 0, nz);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    function isOpen(gx, gy) { return grid[gy] && grid[gy][gx] === 0; }
    for (y = 0; y < GH; y++) for (x = 0; x < GW; x++) if (grid[y][x]) {
      if (isOpen(x, y - 1)) quad(x + 1, y, x, y, 0, -1);        // face nord
      if (isOpen(x, y + 1)) quad(x, y + 1, x + 1, y + 1, 0, 1);  // face sud
      if (isOpen(x - 1, y)) quad(x, y, x, y + 1, -1, 0);         // face ouest
      if (isOpen(x + 1, y)) quad(x + 1, y + 1, x + 1, y, 1, 0);  // face est
    }
    var wg = new T.BufferGeometry();
    wg.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    wg.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    wg.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    wg.setIndex(idx);
    scene.add(new T.Mesh(wg, new T.MeshPhongMaterial({ map: brick, shininess: 5 })));
    var fl = new T.Mesh(new T.PlaneGeometry(GW, GH), new T.MeshPhongMaterial({ map: floor }));
    fl.rotation.x = -Math.PI / 2; fl.position.set(GW / 2, 0, GH / 2); scene.add(fl);
    var ce = new T.Mesh(new T.PlaneGeometry(GW, GH), new T.MeshPhongMaterial({ map: ceil }));
    ce.rotation.x = Math.PI / 2; ce.position.set(GW / 2, 1, GH / 2); scene.add(ce);

    scene.fog = new T.Fog(0x000000, 1.5, 9);
    scene.add(new T.AmbientLight(0xffffff, 0.35));
    var lamp = new T.PointLight(0xfff2cc, 1.1, 8); scene.add(lamp);
    camera.fov = 70; camera.near = 0.03; camera.updateProjectionMatrix();

    var DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];                 // N E S O
    function open(gx, gy) { return isOpen(gx, gy); }
    // Une « marche » continue : position réelle (px, pz), tuile visée (tx, ty), direction courante
    var tx, ty, dir, nextDir, px, pz, yaw, roll = 0, rollTarget = 0, rollTimer = 18 + Math.random() * 25, bob = 0;
    do { tx = 1 + 2 * rnd(CW); ty = 1 + 2 * rnd(CH); } while (grid[ty][tx]);
    px = tx + 0.5; pz = ty + 0.5; dir = rnd(4);
    function choose(fx, fy, d) {
      var opts = [], i;
      for (i = 0; i < 4; i++) { if (i === (d + 2) % 4) continue; if (open(fx + DIRS[i][0], fy + DIRS[i][1])) opts.push(i); }
      if (!opts.length) return (d + 2) % 4;
      if (opts.indexOf(d) >= 0 && Math.random() < 0.65) return d;
      return opts[rnd(opts.length)];
    }
    dir = choose(tx, ty, dir); yaw = -dir * Math.PI / 2;
    // tuile suivante
    var cx = tx, cy = ty;
    tx = cx + DIRS[dir][0]; ty = cy + DIRS[dir][1];
    nextDir = choose(tx, ty, dir);
    var SPEED = 0.85;

    function angDiff(a, b) { var d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

    // Le rat
    var rat = makeRat(T); rat.visible = false; scene.add(rat);
    var ratState = null, ratTimer = 9 + Math.random() * 8;
    function spawnRat() {
      // on le fait apparaître sur la ligne de vue, quelques cases devant la caméra
      var fx = DIRS[dir][0], fy = DIRS[dir][1], rx = tx, ry = ty, n = 0;
      while (open(rx + fx, ry + fy) && n < 5) { rx += fx; ry += fy; n++; }
      if (n < 2) return false;
      ratState = { x: rx, y: ry, tx: rx, ty: ry, px: rx + 0.5, pz: ry + 0.5, dir: (dir + 2) % 4 === 0 ? 0 : dir, left: 22 + rnd(14), yaw: 0, t: 0 };
      ratState.dir = dir;
      rat.visible = true; rat.position.set(ratState.px, 0, ratState.pz);
      return true;
    }
    function stepRat(dt) {
      var r = ratState; r.t += dt;
      var dx = r.tx + 0.5 - r.px, dz = r.ty + 0.5 - r.pz, dist = Math.sqrt(dx * dx + dz * dz), mv = 1.2 * dt;
      while (mv > 0) {
        if (dist < 1e-4) {
          if (r.left <= 0) { rat.visible = false; ratState = null; return; }
          r.left--;
          var o = [], i;
          for (i = 0; i < 4; i++) { if (i === (r.dir + 2) % 4) continue; if (open(r.tx + DIRS[i][0], r.ty + DIRS[i][1])) o.push(i); }
          r.dir = o.length ? (o.indexOf(r.dir) >= 0 && Math.random() < 0.6 ? r.dir : o[rnd(o.length)]) : (r.dir + 2) % 4;
          r.tx += DIRS[r.dir][0]; r.ty += DIRS[r.dir][1];
          dx = r.tx + 0.5 - r.px; dz = r.ty + 0.5 - r.pz; dist = Math.sqrt(dx * dx + dz * dz);
        }
        var s = Math.min(mv, dist);
        r.px += dx / dist * s; r.pz += dz / dist * s; dist -= s; mv -= s;
        if (dist <= 1e-4) { r.px = r.tx + 0.5; r.pz = r.ty + 0.5; dist = 0; dx = dz = 0; }
        else { dx = r.tx + 0.5 - r.px; dz = r.ty + 0.5 - r.pz; }
      }
      var want = Math.atan2(DIRS[r.dir][0], DIRS[r.dir][1]);
      r.yaw += angDiff(r.yaw, want) * (1 - Math.exp(-dt * 10));
      rat.position.set(r.px, Math.abs(Math.sin(r.t * 14)) * 0.012, r.pz);
      rat.rotation.y = r.yaw;
      if (rat.userData.tail) rat.userData.tail.rotation.z = Math.sin(r.t * 9) * 0.35;
    }

    return function (dt) {
      // Avancer à vitesse constante, sans jamais s'arrêter : les virages sont arrondis par lissage du cap
      var mv = SPEED * dt, guard = 0;
      while (mv > 0 && guard++ < 6) {
        var gx = tx + 0.5 - px, gz = ty + 0.5 - pz, dist = Math.sqrt(gx * gx + gz * gz);
        if (dist <= mv) {
          px = tx + 0.5; pz = ty + 0.5; mv -= dist;
          dir = nextDir; cx = tx; cy = ty;
          tx = cx + DIRS[dir][0]; ty = cy + DIRS[dir][1];
          nextDir = choose(tx, ty, dir);
        } else { px += gx / dist * mv; pz += gz / dist * mv; mv = 0; }
      }
      // cap visé : la direction du segment courant, ou la suivante quand on est proche du virage
      var remain = Math.abs(tx + 0.5 - px) + Math.abs(ty + 0.5 - pz);
      var aim = (remain < 0.55 ? nextDir : dir);
      var wantYaw = -aim * Math.PI / 2;
      yaw += angDiff(yaw, wantYaw) * (1 - Math.exp(-dt * 4));
      bob += dt * 5;

      // Le « retournement » : de temps en temps l'écran fait un demi-tour sur lui-même
      rollTimer -= dt;
      if (rollTimer <= 0) { rollTarget = rollTarget === 0 ? Math.PI : 0; rollTimer = rollTarget ? 7 + Math.random() * 6 : 25 + Math.random() * 30; }
      roll += (rollTarget - roll) * (1 - Math.exp(-dt * 1.1));

      camera.position.set(px, 0.5 + Math.sin(bob) * 0.008, pz);
      camera.rotation.set(0, yaw, roll, 'YXZ');
      lamp.position.copy(camera.position);

      // Le rat passe de temps en temps
      if (ratState) stepRat(dt);
      else { ratTimer -= dt; if (ratTimer <= 0) { ratTimer = 25 + Math.random() * 30; spawnRat(); } }
    };
  }

  /* ============================== 3D FLOWERBOX ============================== */
  // Un cube aux faces colorées qui se creuse puis s'étire en étoile à pointes, avant de redevenir cube
  function flowerScene(T, scene, camera) {
    scene.add(new T.AmbientLight(0xffffff, 0.4));
    var l1 = new T.DirectionalLight(0xffffff, 0.9); l1.position.set(4, 6, 5); scene.add(l1);
    var l2 = new T.DirectionalLight(0xffffff, 0.45); l2.position.set(-5, -3, -4); scene.add(l2);
    var FACES = [0x2cf02c, 0x1fb2b2, 0xd030d8, 0x3a62ff, 0xffd21f, 0xff3b3b];
    var n = 26, base = [], cols = [], idx = [], f, i, j;
    // 6 faces, chacune une grille (n+1)² projetée sur le cube [-1,1]³
    for (f = 0; f < 6; f++) {
      var axis = f >> 1, sign = (f & 1) ? -1 : 1, c = new T.Color(FACES[f]), start = base.length / 3;
      for (j = 0; j <= n; j++) for (i = 0; i <= n; i++) {
        var u = i / n * 2 - 1, v = j / n * 2 - 1, p = [0, 0, 0];
        p[axis] = sign; p[(axis + 1) % 3] = u; p[(axis + 2) % 3] = v;
        base.push(p[0], p[1], p[2]); cols.push(c.r, c.g, c.b);
      }
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
        var a0 = start + j * (n + 1) + i, a1 = a0 + 1, a2 = a0 + n + 1, a3 = a2 + 1;
        if (sign > 0) idx.push(a0, a2, a1, a1, a2, a3); else idx.push(a0, a1, a2, a1, a3, a2);
      }
    }
    var geo = new T.BufferGeometry(), pos = new Float32Array(base.length);
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
    geo.setIndex(idx);
    var mesh = new T.Mesh(geo, new T.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0x666666, side: T.DoubleSide }));
    scene.add(mesh);
    camera.fov = 50; camera.updateProjectionMatrix(); camera.position.set(0, 0, 9); camera.lookAt(0, 0, 0);

    var t = -4.9;                                                // on démarre sur le cube
    function deform(k, m, s0) {
      for (var q = 0; q < base.length; q += 3) {
        var x = base[q], y = base[q + 1], z = base[q + 2];
        var corner = Math.pow(Math.abs(x * y * z), m);           // 1 aux coins, 0 au centre des faces et sur les arêtes
        var sc = s0 + k * corner;
        pos[q] = x * sc; pos[q + 1] = y * sc; pos[q + 2] = z * sc;
      }
      geo.attributes.position.needsUpdate = true;
      geo.computeVertexNormals();
    }
    return function (dt) {
      t += dt;
      var w = 0.5 + 0.5 * Math.sin(t * 0.32);                    // 0 = cube creusé, 1 = étoile à pointes
      var e = w * w * w;                                          // le cube dure plus longtemps que l'étoile
      deform(0.25 + 2.6 * e, 1.6 + 1.6 * e, 0.78 - 0.5 * e);
      mesh.rotation.x = t * 0.22; mesh.rotation.y = t * 0.31; mesh.rotation.z = Math.sin(t * 0.17) * 0.5;
      var s = 1.15 - 0.35 * e;
      mesh.scale.setScalar(s);
      mesh.position.set(Math.sin(t * 0.11) * 2.2, Math.sin(t * 0.15) * 1.1, 0);
    };
  }

  window.XPSaver = { start: start, stop: stop, running: function () { return !!cur; } };
})();
