// The camera mount in 3D, drawn with plain WebGL. The meshes in js/mount-data.js come
// from our Inventor files and load only when the figure is close to the screen.
(function () {
  var c = document.getElementById('mount'), slider = document.getElementById('apart'), names = document.getElementById('mount-names');
  if (!c) return;
  var gl = c.getContext('webgl', { antialias: true });
  if (!gl) return still();

  // No WebGL, or the parts didn't load: show the CAD picture instead.
  function still() {
    var img = new Image();
    img.src = c.dataset.still; img.className = 'mount-still'; img.alt = c.getAttribute('aria-label');
    c.replaceWith(img); slider.parentNode.hidden = true; slider.parentNode.style.display = 'none';
  }
  new IntersectionObserver(function (es, ob) {
    if (!es[es.length - 1].isIntersecting) return;
    ob.disconnect();
    var s = document.createElement('script');
    s.src = c.dataset.parts; s.onload = start; s.onerror = still;
    document.head.appendChild(s);
  }, { rootMargin: '600px' }).observe(c);

  var COLORS = { green: [.13, .27, .21], light: [.80, .81, .78], steel: [.55, .58, .58], dark: [.15, .17, .16],
    white: [.95, .95, .93], orange: [.95, .36, .10], board: [.16, .45, .28] };
  var NAMES = { pads: 'Anti-slip pads', base: 'Base', mast: 'Mast', 'servo cradle': 'Servo cradle', 'base plate': 'Base plate',
    servo: 'SG90 servo', horn: 'Servo horn', 'camera cradle': 'Camera bracket' };
  var SHARP = 0.8;   // cosine of the angle where two faces count as a corner

  function decode(b64) {
    var raw = atob(b64), b = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i);
    return new Int16Array(b.buffer);
  }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function unit(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  // Turn triangles into shaded faces (smooth over curves) and lines (along corners).
  function build(p) {
    var q = decode(p.data), n = q.length / 3, pts = [], keys = [], faces = [], around = {}, edges = {}, i, k;
    for (i = 0; i < n; i++) {
      pts.push([q[i * 3] / 100, q[i * 3 + 1] / 100, q[i * 3 + 2] / 100]);
      keys.push(q[i * 3] + ',' + q[i * 3 + 1] + ',' + q[i * 3 + 2]);
    }
    for (i = 0; i < n; i += 3) {
      var a = pts[i], b = pts[i + 1], d = pts[i + 2];
      var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      var big = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], f = { big: big, n: unit(big) };
      faces.push(f);
      for (k = 0; k < 3; k++) {
        (around[keys[i + k]] = around[keys[i + k]] || []).push(f);
        var s = i + k, e = i + (k + 1) % 3, id = keys[s] < keys[e] ? keys[s] + '|' + keys[e] : keys[e] + '|' + keys[s];
        (edges[id] = edges[id] || { a: pts[s], b: pts[e], f: [] }).f.push(f.n);
      }
    }
    var tri = [], line = [];
    for (i = 0; i < n; i++) {
      var own = faces[Math.floor(i / 3)].n, sum = [0, 0, 0];
      around[keys[i]].forEach(function (g) {
        if (dot(own, g.n) > SHARP) { sum[0] += g.big[0]; sum[1] += g.big[1]; sum[2] += g.big[2]; }
      });
      tri.push.apply(tri, pts[i].concat(unit(sum)));
    }
    Object.keys(edges).forEach(function (id) {
      var e = edges[id];
      if (e.f.length === 2 && dot(e.f[0], e.f[1]) < SHARP) line.push.apply(line, e.a.concat([0, 0, 1], e.b, [0, 0, 1]));
    });
    var r = 0, lo = Infinity, hi = -Infinity;
    pts.forEach(function (o) { r = Math.max(r, Math.hypot(o[0], o[1])); lo = Math.min(lo, o[2]); hi = Math.max(hi, o[2]); });
    return { lift: p.lift, pan: p.pan, color: COLORS[p.color], tri: buffer(tri), line: buffer(line), r: r, mid: (lo + hi) / 2, name: NAMES[p.name] };
  }
  function buffer(list) {
    var b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list), gl.STATIC_DRAW);
    return { b: b, n: list.length / 6 };
  }

  function start() {
    function shader(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }
    var prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER,
      'attribute vec3 pos,nor;uniform mat4 view;uniform vec2 pan;uniform float lift;varying vec3 n;' +
      'vec3 turn(vec3 v){return vec3(v.x*pan.x-v.y*pan.y,v.x*pan.y+v.y*pan.x,v.z);}' +
      'void main(){vec3 p=turn(pos);p.z+=lift;n=turn(nor);gl_Position=view*vec4(p,1.);}'));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER,
      'precision mediump float;varying vec3 n;uniform vec3 color,eye,sun;uniform float ink;void main(){' +
      'if(ink>.5){gl_FragColor=vec4(color,1.);return;}vec3 m=normalize(n);' +
      'float key=max(dot(m,sun),0.),sky=.5+.5*m.z,shine=pow(max(dot(m,normalize(sun+eye)),0.),40.);' +
      'gl_FragColor=vec4(color*(.34+.26*sky+.52*key)+shine*.16,1.);}'));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return still();
    gl.useProgram(prog); gl.enable(gl.DEPTH_TEST); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
    var U = {};
    ['view', 'pan', 'lift', 'color', 'eye', 'sun', 'ink'].forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });
    var aPos = gl.getAttribLocation(prog, 'pos'), aNor = gl.getAttribLocation(prog, 'nor');
    gl.enableVertexAttribArray(aPos); gl.enableVertexAttribArray(aNor);
    var parts = window.MOUNT.map(build);
    parts.forEach(function (p) {
      if (!p.name) return;
      p.tag = document.createElement('span'); p.tag.textContent = p.name; names.appendChild(p.tag);
    });

    var yaw = 0.55, pitch = 0.34, pan = 0, panGoal = -0.5, apart = 1, apartGoal = 1, raf = null, last = 0, drag = null;
    var reduce = matchMedia('(prefers-reduced-motion: reduce)');
    function use(buf, mode) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf.b);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 24, 12);
      gl.drawArrays(mode, 0, buf.n);
    }
    function draw() {
      var ratio = Math.min(devicePixelRatio || 1, 2), w = c.clientWidth, h = c.clientHeight;
      var W = Math.round(w * ratio), H = Math.round(h * ratio);
      if (!W || !H) return;
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      // the eye looks from +Y, the side the camera faces
      var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      var right = [-cy, sy, 0], back = [sy * cp, cy * cp, sp], up = [-sy * sp, -cy * sp, cp];
      var mid = 104 + 86 * apart, half = Math.max(276 + 210 * apart, 190 * H / W) / 2;
      var D = 900, zoom = D / half, near = 300, far = 1700, A = (far + near) / (near - far), B = 2 * far * near / (near - far);
      var X = right.concat(0), Y = up.concat(-up[2] * mid), Z = back.concat(-back[2] * mid - D), m = [];
      var shift = w < 500 ? -0.3 * apart : 0;   // on phones, leave room for the part names
      for (var k = 0; k < 4; k++) m.push(X[k] * zoom * H / W - shift * Z[k], Y[k] * zoom, Z[k] * A + (k === 3 ? B : 0), -Z[k]);
      gl.uniformMatrix4fv(U.view, false, m); gl.uniform3fv(U.eye, back);
      // the light stays over the viewer's left shoulder
      gl.uniform3fv(U.sun, unit([0, 1, 2].map(function (i) { return -0.55 * right[i] + 0.6 * up[i] + 0.75 * back[i]; })));
      parts.forEach(function (p) {
        gl.uniform2f(U.pan, p.pan ? Math.cos(pan) : 1, p.pan ? Math.sin(pan) : 0);
        gl.uniform1f(U.lift, p.lift * apart);
        gl.uniform1f(U.ink, 0); gl.uniform3fv(U.color, p.color); use(p.tri, gl.TRIANGLES);
        gl.uniform1f(U.ink, 1); gl.uniform3fv(U.color, p.color.map(function (v) { return v * 0.42; })); use(p.line, gl.LINES);
        if (!p.tag) return;
        var z = p.mid + p.lift * apart, depth = D - back[2] * (z - mid), px = zoom * h / 2 / depth;
        p.tag.style.transform = 'translate(' + (w / 2 * (1 + shift) + p.r * px + 8).toFixed(1) + 'px,' + (h / 2 - up[2] * (z - mid) * px - 10).toFixed(1) + 'px)';
        p.tag.style.opacity = Math.max(0, Math.min(1, (apart - 0.6) * 4));
      });
    }
    function frame(now) {
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
      apart += (apartGoal - apart) * Math.min(1, dt * 5); pan += (panGoal - pan) * Math.min(1, dt * 6);
      var rest = Math.abs(apart - apartGoal) + Math.abs(pan - panGoal) < 0.002;
      if (rest || reduce.matches) { apart = apartGoal; pan = panGoal; rest = true; }
      draw();
      raf = rest ? null : requestAnimationFrame(frame);
    }
    function kick() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }

    slider.addEventListener('input', function () { apartGoal = slider.value / 100; kick(); });
    c.addEventListener('keydown', function (e) {
      var d = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key];
      if (!d) return;
      e.preventDefault(); yaw += d[0]; pitch = Math.max(-0.1, Math.min(1.3, pitch + d[1])); kick();
    });
    c.addEventListener('pointerdown', function (e) { drag = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); });
    ['pointerup', 'pointercancel'].forEach(function (n) { c.addEventListener(n, function () { drag = null; }); });
    window.addEventListener('pointermove', function (e) {
      var b = c.getBoundingClientRect();
      if (b.bottom < 0 || b.top > innerHeight) return;
      if (drag) {
        yaw += (e.clientX - drag[0]) * 0.008;
        pitch = Math.max(-0.1, Math.min(1.3, pitch + (e.clientY - drag[1]) * 0.006));
        drag = [e.clientX, e.clientY];
      }
      // aim the bracket at the pointer, within the servo's 90 degrees each way
      var side = (e.clientX - b.left - b.width / 2) / (b.width / 2);
      panGoal = Math.max(-1.57, Math.min(1.57, -yaw - Math.atan(side * 1.4)));
      kick();
    }, { passive: true });
    new ResizeObserver(kick).observe(c);
    // the parts slide together once, when the figure first comes into view
    new IntersectionObserver(function (es, ob) {
      if (es[es.length - 1].isIntersecting) { ob.disconnect(); apartGoal = slider.value / 100; kick(); }
    }, { threshold: 0.5 }).observe(c);
    draw();
  }
})();
