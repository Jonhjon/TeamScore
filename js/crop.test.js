const { layout, move, fit, validate } = require('./crop');

test.each([
    [600, 300, -160, 0, 640, 320],
    [300, 600, 0, -160, 320, 640],
    [120, 120, 0, 0, 320, 320]
])('圖片 %i × %i 預設置中並填滿圓框', (width,height,x,y,w,h) => {
    expect(layout({width,height}, {x:.5,y:.5}, 1)).toEqual([x,y,w,h]);
});

test('拖曳後以選取的主體為中心縮放，不改動原座標', () => {
    const size = {width:600,height:300};
    const origin = Object.freeze({x:.5,y:.5});
    const focus = move(size,origin,1,.25,0);
    expect(focus).toEqual({x:.375,y:.5});
    expect(layout(size,focus,2)).toEqual([-320,-160,1280,640]);
});

test('可將邊緣主體置中並限制拖動範圍', () => {
    expect(move({width:600,height:300},{x:.5,y:.5},2,4,-3)).toEqual({x:0,y:1});
});

test.each([[600,300],[200,1000],[320,320]])('完整顯示時四角都在圓框內 %i × %i', (width,height) => {
    const size = {width,height};
    const [x,y,w,h] = layout(size,{x:.5,y:.5},fit(size));
    expect(Math.hypot(w,h)).toBeLessThanOrEqual(320);
    expect(x+w/2).toBeCloseTo(160);
    expect(y+h/2).toBeCloseTo(160);
});

test('只接受支援的圖片格式與合理的大小', () => {
    for (const type of ['image/png','image/jpeg','image/webp']) {
        expect(() => validate({type,size:1024})).not.toThrow();
    }
    expect(() => validate({type:'image/svg+xml',size:512})).toThrow();
    expect(() => validate({type:'image/png',size:10485761})).toThrow();
    expect(() => validate({type:'image/png',size:0})).toThrow();
});

test('預覽支援觸控、鍵盤、重設、保存及取消', async () => {
    const ctx = { fillRect: jest.fn(), drawImage: jest.fn(), clearRect: jest.fn() };
    const nodes = {
        dialog: { showModal: jest.fn(), close: jest.fn() },
        preview: {
            getContext: () => ctx, toDataURL: () => 'jpeg', setPointerCapture: jest.fn(),
            getBoundingClientRect: () => ({width:160,height:160})
        },
        zoom: { get valueAsNumber() { return Number(this.value); } },
        fit: {}, reset: {}, cancel: {}, save: {}, value: {}, name: {}
    };
    global.document = {getElementById: id => nodes[id.slice(5)]};
    try {
        const start = () => require('./crop').edit({width:600,height:300}, '藍隊');
        const task = start();
        const canvas = nodes.preview;
        const touch = {pointerId:1,button:0,isPrimary:true,clientX:40,clientY:80};
        canvas.onpointerdown({...touch,isPrimary:false});
        canvas.onpointerdown(touch);
        canvas.onpointermove({...touch,clientX:80});
        expect(ctx.drawImage.mock.lastCall.slice(1)).toEqual([-80,0,640,320]);
        canvas.onlostpointercapture();
        canvas.onpointermove(touch);
        canvas.onkeydown({key:'Tab'});
        canvas.onkeydown({key:'ArrowLeft',preventDefault:jest.fn(),shiftKey:true});
        expect(ctx.drawImage.mock.lastCall[1]).toBeCloseTo(-90);
        nodes.fit.onclick();
        expect(nodes.zoom.value).toBeLessThan(1);
        nodes.reset.onclick();
        expect(nodes.zoom.value).toBe(1);
        nodes.save.onclick();
        await expect(task).resolves.toBe('jpeg');
        const cancelled = start();
        nodes.cancel.onclick();
        await expect(cancelled).resolves.toBeNull();
        const escape = start();
        nodes.dialog.oncancel({preventDefault:jest.fn()});
        await expect(escape).resolves.toBeNull();
    } finally {
        delete global.document;
    }
});
