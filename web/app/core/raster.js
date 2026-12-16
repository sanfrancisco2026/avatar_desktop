// Software texture mapping for the portrait mesh. Keep the input immutable,
// render into one reusable pixel buffer, then composite the mouth in Canvas 2D.
((T)=>{
  'use strict'
  const clamp=(x,max)=>x<0?0:x>max?max:x
  function raster(source,ctx,width,height){
    const stride=width, input=new Uint32Array(source.data.buffer)
    const frame=ctx.createImageData(width,height),out=new Uint32Array(frame.data.buffer)
    const step=6,cols=Math.ceil(width/step),rows=Math.ceil(height/step)
    const dx=width/cols,dy=height/rows
    const prev=new Float32Array(2*(cols+1)),next=new Float32Array(prev.length)
    const fixed=[new Uint8Array(cols+1),new Uint8Array(cols+1)]
    const point=[0,0]
    // Bilinear interpolation with transparent pixels weighted by coverage.
    // On opaque skin the two packed pairs can be interpolated together.
    const pair=0x00ff00ff
    function mix(a,b,k){
      const l=((a&pair)*(256-k)+(b&pair)*k)>>>8
      const h=((a>>>8&pair)*(256-k)+(b>>>8&pair)*k)
      return (l&pair)|(h&0xff00ff00)
    }
    function sample(u,v){
      u=clamp(u-.5,width-1.001);v=clamp(v-.5,height-1.001)
      const i=u|0,j=v|0,p=i+j*stride
      const a=input[p],b=input[p+1],c=input[p+stride],d=input[p+stride+1]
      if((a|b|c|d)===0)return 0
      const x=(u-i)*256|0,y=(v-j)*256|0
      if((a&b&c&d)>>>24===255)return mix(mix(a,b,x),mix(c,d,x),y)
      const l=(a>>>24)*(256-x)*(256-y),r=(b>>>24)*x*(256-y)
      const s=(c>>>24)*(256-x)*y,t=(d>>>24)*x*y,total=l+r+s+t
      if(total<32768)return 0
      const red=((a&255)*l+(b&255)*r+(c&255)*s+(d&255)*t)/total
      const green=((a>>8&255)*l+(b>>8&255)*r+(c>>8&255)*s+(d>>8&255)*t)/total
      const blue=((a>>16&255)*l+(b>>16&255)*r+(c>>16&255)*s+(d>>16&255)*t)/total
      return ((total+32768)>>16)<<24 | blue<<16 | green<<8 | (red|0)
    }
    // Each triangle has a right angle in the source texture. Solve for
    // its inverse mapping just once, then walk horizontal spans by addition.
    function triangle(ax,ay,bx,by,cx,cy,u,v,du,dv){
      const ex=bx-ax,ey=by-ay,fx=cx-ax,fy=cy-ay,det=ex*fy-ey*fx
      if(Math.abs(det)<.001)return
      const ux=du*fy/det,uy=-du*fx/det,vx=-dv*ey/det,vy=dv*ex/det
      const top=Math.max(0,Math.ceil(Math.min(ay,by,cy)-.5))
      const bottom=Math.min(height,Math.ceil(Math.max(ay,by,cy)-.5))
      for(let y=top;y<bottom;y++){
        const sy=y+.5,ab=(ay>sy)!==(by>sy),ac=(ay>sy)!==(cy>sy)
        const left=ab?ax+(sy-ay)*ex/ey:bx+(sy-by)*(cx-bx)/(cy-by)
        const right=ac?ax+(sy-ay)*fx/fy:bx+(sy-by)*(cx-bx)/(cy-by)
        const x0=Math.max(0,Math.ceil(Math.min(left,right)-.5))
        const x1=Math.min(width,Math.ceil(Math.max(left,right)-.5))
        let tu=u+(x0+.5-ax)*ux+(sy-ay)*uy,tv=v+(x0+.5-ax)*vx+(sy-ay)*vy
        for(let x=x0,p=y*stride+x0;x<x1;x++,p++,tu+=ux,tv+=vx)out[p]=sample(tu,tv)
      }
    }
    return function paint(f,displace){
      out.fill(0)
      let above=prev,row=next
      for(let j=0;j<=rows;j++){
        const v=j*dy,here=fixed[j%2],prior=fixed[1-j%2]
        for(let i=0;i<=cols;i++){
          const u=i*dx
          displace(u,v,f.cps,f.jaw,f.head,point,f.torso)
          here[i]=point[0]===u&&point[1]===v
          row[2*i]=i===0?Math.min(0,point[0]):i===cols?Math.max(width,point[0]):point[0]
          row[2*i+1]=j===rows?Math.max(height,point[1]):point[1]
        }
        if(j)for(let i=0;i<cols;i++){
          // Copy whole runs of stationary cells straight from the photo.
          // In particular the collar, neck seam and alpha edge should never
          // pass through the triangle sampler, even at fractional row heights.
          if(here[i]&&prior[i]&&here[i+1]&&prior[i+1]){
            const left=Math.ceil(i*dx-.5)
            while(i+1<cols&&here[i+2]&&prior[i+2])i++
            const right=Math.ceil((i+1)*dx-.5)
            const bottom=Math.ceil(row[2*i+1]-.5)
            for(let y=Math.ceil(above[2*i+1]-.5);y<bottom;y++){
              const start=y*stride+left
              out.set(input.subarray(start,y*stride+right),start)
            }
            continue
          }
          const k=i*2
          triangle(above[k],above[k+1],above[k+2],above[k+3],row[k],row[k+1],i*dx,v-dy,dx,dy)
          triangle(row[k+2],row[k+3],row[k],row[k+1],above[k+2],above[k+3],(i+1)*dx,v,-dx,-dy)
        }
        const swap=above;above=row;row=swap
      }
      ctx.putImageData(frame,0,0)
    }
  }
  T.raster=raster
})(window.TAS)
