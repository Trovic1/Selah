const r = SlideRender.mount(document.getElementById('screen'));
r.show({ kind: 'black' }, { animate: false });
window.api.output.onSlide((slide) => r.show(slide));
