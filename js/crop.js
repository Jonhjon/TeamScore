const Crop = (() => {
    const side = 320;
    const center = { x: .5, y: .5 };
    const clamp = n => Math.min(1, Math.max(0, n));

    function validate(file) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
            !file.size || file.size > 10485760) {
            throw new Error('請選擇 10 MB 以內的 JPG、PNG 或 WebP 圖片。');
        }
    }

    // The focus is a point in the source image, independent of the displayed canvas size.
    function layout({width, height}, focus, zoom) {
        const scale = side * zoom / Math.min(width, height);
        const w = width * scale;
        const h = height * scale;
        return [side / 2 - focus.x * w, side / 2 - focus.y * h, w, h];
    }

    function move(bitmap, focus, zoom, dx, dy) {
        const [,,w,h] = layout(bitmap, focus, zoom);
        return {x: clamp(focus.x - dx * side / w), y: clamp(focus.y - dy * side / h)};
    }

    function fit({width,height}) {
        return .98 * Math.min(width,height) / Math.hypot(width,height);
    }

    function bindMovement(canvas, pan) {
        let last = null;
        canvas.onpointerdown = e => {
            if (!e.isPrimary || e.button !== 0) return;
            canvas.setPointerCapture(e.pointerId);
            last = e;
        };
        canvas.onpointermove = e => {
            if (last?.pointerId !== e.pointerId) return;
            const {width,height} = canvas.getBoundingClientRect();
            pan((e.clientX - last.clientX) / width, (e.clientY - last.clientY) / height);
            last = e;
        };
        canvas.onlostpointercapture = () => { last = null; };
        canvas.onkeydown = e => {
            const step = (e.shiftKey ? 10 : 1) / side;
            const offset = {ArrowLeft:[-step,0], ArrowRight:[step,0],
                ArrowUp:[0,-step], ArrowDown:[0,step]}[e.key];
            if (!offset) return;
            e.preventDefault();
            pan(...offset);
        };
    }

    function edit(bitmap, name) {
        const get = id => document.getElementById('crop-' + id);
        const dialog = get('dialog');
        const canvas = get('preview');
        const slider = get('zoom');
        const ctx = canvas.getContext('2d');
        let focus = center;
        slider.min = Math.min(.5,fit(bitmap));
        get('name').textContent = name;
        const draw = () => {
            ctx.fillStyle = '#fff';
            ctx.fillRect(0,0,side,side);
            ctx.drawImage(bitmap,...layout(bitmap,focus,slider.valueAsNumber));
            get('value').textContent = Math.round(slider.valueAsNumber * 100) + '%';
        };
        const recenter = zoom => { focus = center; slider.value = zoom; draw(); };
        bindMovement(canvas, (x,y) => {
            focus = move(bitmap,focus,slider.valueAsNumber,x,y);
            draw();
        });
        slider.oninput = draw;
        get('fit').onclick = () => recenter(fit(bitmap));
        get('reset').onclick = () => recenter(1);
        recenter(1);
        dialog.showModal();
        return new Promise(resolve => {
            function finish(saved) {
                dialog.close();
                resolve(saved ? canvas.toDataURL('image/jpeg', .9) : null);
                canvas.onpointerdown = canvas.onpointermove = canvas.onkeydown = null;
                slider.oninput = get('fit').onclick = get('reset').onclick = null;
                get('save').onclick = get('cancel').onclick = dialog.oncancel = null;
                ctx.clearRect(0,0,side,side);
            }
            get('cancel').onclick = () => finish(false);
            get('save').onclick = () => finish(true);
            dialog.oncancel = e => { e.preventDefault(); finish(false); };
        });
    }

    return {layout, move, fit, validate, edit};
})();

if (typeof module !== 'undefined') module.exports = Crop;
