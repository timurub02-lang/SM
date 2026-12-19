export function paintWinter(canvas, lights, village, countdown) {
    const w = village ? 232 : 1200;
    canvas.width = w * 2;
    canvas.height = village ? 390 : 188;
    const c = canvas.getContext("2d");
    if (!c)
        return;
    c.scale(2, 2);
    let seed = 22, R = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    function dot(x, y, r, col) { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
    function line(x, y, a, b, col, l) { c.strokeStyle = col; c.lineWidth = l; c.beginPath(); c.moveTo(x, y); c.lineTo(a, b); c.stroke(); }
    for (let i = 0; i < (village ? 19 : 45); i++) {
        const f = document.createElement("i"), size = 2 + R() * 3;
        f.style.cssText = "left:" + R() * 99 + "%;animation-duration:" + (5 + R() * 7) + "s;animation-delay:-" + R() * 12 + "s;opacity:" + (0.5 + 0.5 * R()) + ";width:" + size + "px;height:" + size + "px";
        lights.append(f);
    }
    if (village) {
        let sky = c.createLinearGradient(0, 0, 0, 180);
        sky.addColorStop(0, "#548ed900");
        sky.addColorStop(0.55, "#548ed9");
        sky.addColorStop(1, "#153666");
        c.fillStyle = sky;
        c.fillRect(0, 0, 232, 195);
        for (let j = 0; j < 130; j++)
            dot(R() * 232, R() * 180, 1.4 * R(), "#fff");
        c.fillStyle = "white";
        c.textAlign = "center";
        c.font = "bold 19px Arial";
        c.fillText(countdown ? "\u0414\u043E \u041D\u043E\u0432\u043E\u0433\u043E \u0433\u043E\u0434\u0430" : "\u0421 \u041D\u043E\u0432\u044B\u043C \u0433\u043E\u0434\u043E\u043C!", 116, 94);
        c.font = "bold 23px Arial";
        c.fillText(countdown || "2027", 116, 121);
        for (let j = 0; j < 40; j++) {
            let x = R() * 232, h = 22 + R() * 38 + Math.abs(x - 116) * 0.28;
            for (let i = 0; i < h; i++) {
                let y = 186 - h + i;
                line(x, y, x + (R() - 0.5) * i * 0.67, y + 6, j < 22 ? "#8ab8eb" : "#144376", 2);
            }
        }
        for (let x of [75, 103, 143]) {
            let y = x == 103 ? 148 : 159;
            c.fillStyle = "#21385d";
            c.fillRect(x, y, 27, 34);
            for (let a of [5, 17]) {
                c.fillStyle = "#ffcb6b";
                c.fillRect(x + a, y + 5, 5, 8);
            }
            for (let a of [-1, 1])
                line(x + 13, y - 12, x + 13 + a * 17, y + 2, "white", 4);
        }
        dot(45, 456, 280, "#deefff");
        dot(201, 373, 202, "white");
        return;
    }
    function sprig(x, y, A, L, light) {
        let dx = Math.cos(A), dy = Math.sin(A);
        line(x, y, x + dx * L, y + dy * L, "#614531", 1.3);
        let colors = ["#05271f", "#06372a", "#104433", "#18503c", "#21654b", "#39805e", "#55956e", "#88b598", "#c5ddd0"];
        for (let i = 0; i < L * 2.7; i++) {
            let u = i / (L * 2.7), v = (0.5 + R() * 0.85) * (1 - u * 0.58) * 17, ang = A + (i % 2 ? 1 : -1) * (0.32 + R() * 0.94) * (1 - u * 0.48);
            let X = x + dx * u * L, Y = y + dy * u * L;
            let k = Math.floor(light + R() * 4);
            line(X, Y, X + v * Math.cos(ang), Y + v * Math.sin(ang), colors[k], 0.45 + R() * 0.85);
            if (R() < 0.075)
                line(X + v * 0.78 * Math.cos(ang), Y + v * 0.78 * Math.sin(ang), X + v * Math.cos(ang), Y + v * Math.sin(ang), "#deeff5bb", 1.1);
        }
    }
    for (let layer = 0; layer < 3; layer++) {
        for (let x = -45; x < w + 55; x += 36 + R() * 19) {
            let dir = R() < 0.5 ? 1 : -1, y = -8 + R() * 10 + 8 * Math.cos(x / 62) - layer * 4;
            for (let k = 0; k < 6; k++) {
                let a = 0.08 + k * 0.26 + R() * 0.18;
                sprig(x + dir * (5 - k) * 6, y + 5, dir > 0 ? a : Math.PI - a, 30 + R() * 20, layer + Math.floor(R() * 2));
            }
        }
    }
    for (let j = 9; j < w; j += 21 + R() * 22) {
        let y = 14 + 13 * Math.cos(j / 54) + R() * 14;
        dot(j, y, 4, "#e5a450");
        let e = document.createElement("em");
        e.style.cssText = "left:" + (j / w * 100) + "%;top:" + (y / 94 * 100) + "%;animation-duration:" + (1 + R() * 1.7) + "s;animation-delay:-" + R() * 5 + "s";
        lights.append(e);
    }
    for (let j = 42; j < w; j += 122) {
        let y = 47 + R() * 22, r = 8 + R() * 7;
        line(j, 25, j, y, "#d79838", 1);
        line(j, y - r - 3, j, y - r + 2, "#efbb53", 5);
        let g = c.createRadialGradient(j - 4, y - 5, 0, j, y, r), red = j % 244 == 42;
        g.addColorStop(0, "white");
        g.addColorStop(0.3, red ? "#ff6462" : "#ffe699");
        g.addColorStop(1, red ? "#a00b32" : "#bd6b16");
        dot(j, y, r, g);
    }
}
