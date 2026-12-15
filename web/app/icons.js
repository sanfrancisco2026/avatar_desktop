(()=>{
 const paths={
 chat:'M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-2.8-.2-4-.8L3 21l1.6-5a9 9 0 1 1 16.4-4.5ZM8.5 11.5h.1m3.4 0h.1m3.4 0h.1',
 sliders:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h5m4 0h9M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm-5 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
 grid:'M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm10 0h7v7h-7ZM3 14h7v7H3Zm11 0h7v7h-7Z',
 folder:'M3 18V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v1M3 18l2-6a2 2 0 0 1 2-1h15l-2 7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
 users:'M16 20v-1a5 5 0 0 0-5-5H8a5 5 0 0 0-5 5v1M13.5 7.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-3.5a4 4 0 0 1 0 7m1 3a5 5 0 0 1 4 5v1',
 expand:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
 shrink:'M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4',
 x:'m6 6 12 12m0-12L6 18',down:'m6 9 6 6 6-6',up:'M12 19V5m-6 6 6-6 6 6',arrow:'M6 18 18 6M7 6h11v11',
 book:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1Zm0 0v14',
 reset:'M3 5v5h5M3.5 10a8.5 8.5 0 1 1 1.3 7',
 spark:'M9 3c.9 6 2.2 8 8 9-5.8 1-7.1 3-8 9-.8-6-2.2-8-8-9 5.8-1 7.2-3 8-9ZM19 1l1 3 3 1-3 1-1 3-1-3-3-1 3-1Zm0 15 .8 2.3 2.2.7-2.2.8L19 22l-.7-2.2L16 19l2.3-.7Z',
 mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0Zm-4 6a7 7 0 0 0 14 0m-7 7v4m-4 0h8',
 lock:'M7 10V7a5 5 0 1 1 10 0v3m-10 0h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm5 5v1',
 image:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2Zm-2 14 5-5 4 4 4-6 5 7M10 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
 play:'M7 4v16l13-8Z',stop:'M5 5h14v14H5Z',
 file:'M5 3h9l5 5v13H5Zm9 0v6h5M8 13h8m-8 4h5',text:'M4 8V5h16v3m-8-3v14m-4 0h8',
 globe:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM3 12h18m-9-9q-8 9 0 18 8-9 0-18',
 upload:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
 plus:'M12 4v16M4 12h16',check:'m4 12 5 5 11-11',
 trash:'M4 6h16m-11 0V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7',
 edit:'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1Zm10-10 4 4',
 cloud:'M8 18H6a4.5 4.5 0 0 1-.5-9 7 7 0 0 1 13.4 1 4 4 0 0 1 .1 8h-1M9 16l3 3 5-6'
 }
 window.icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[k]+'"/></svg>'
 for(const el of document.querySelectorAll('[data-icon]'))el.innerHTML=icon(el.dataset.icon)
})()
