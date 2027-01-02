import * as T from './lib/three.module.min.js';
const CC=[0,1.30,0],CR=[.56,.50,.52];
// 臉：貼在頭上的透明圖，五官線條才會平滑
const A0=-72,A1=72,E0=-52,E1=42,PX=7;
function draw(kind,st){const c=document.createElement('canvas');c.width=(A1-A0)*PX;c.height=(E1-E0)*PX;const x=c.getContext('2d');const X=a=>(a-A0)*PX,Y=e=>(E1-e)*PX;
  const sq=1.12;const bl=(a,e)=>{const g=x.createRadialGradient(0,0,0,0,0,10.5*PX);g.addColorStop(0,'rgba(255,112,105,.62)');g.addColorStop(.55,'rgba(255,120,110,.36)');g.addColorStop(1,'rgba(255,130,120,0)');x.save();x.translate(X(a),Y(e));x.scale(1,.72);x.fillStyle=g;x.beginPath();x.arc(0,0,11*PX,0,7);x.fill();x.restore();
    x.strokeStyle='rgba(226,88,84,.5)';x.lineWidth=.65*PX;x.lineCap='round';for(const d of[-2.4,0,2.4]){x.beginPath();x.moveTo(X(a+d)+3,Y(e)-5);x.lineTo(X(a+d)-3,Y(e)+5);x.stroke()}};
  bl(-38,-19);bl(38,-19);const ink='#3a2320';
  for(const s of[-1,1]){const a=s*21.5,e=-6;x.fillStyle=ink;
    if(st==='blink'||kind==='笑'){x.strokeStyle=ink;x.lineWidth=1.5*PX;x.lineCap='round';x.beginPath();st==='blink'?x.arc(X(a),Y(e+5),6*PX,Math.PI*.28,Math.PI*.72):x.arc(X(a),Y(e-3.5),4.6*PX,Math.PI*1.12,Math.PI*1.88);x.stroke()}
    else{x.beginPath();x.ellipse(X(a),Y(e),5*PX,8*PX,0,0,7);x.fill();const g=x.createLinearGradient(0,Y(e+8),0,Y(e-8));g.addColorStop(.45,'rgba(120,66,48,0)');g.addColorStop(1,'rgba(150,84,58,.85)');x.fillStyle=g;x.beginPath();x.ellipse(X(a),Y(e),4.3*PX,7.3*PX,0,0,7);x.fill();
      x.fillStyle='#fff';x.beginPath();x.ellipse(X(a+1.4),Y(e+3.4),1.8*PX,2.3*PX,0,0,7);x.fill();x.globalAlpha=.8;x.beginPath();x.arc(X(a-1.6),Y(e-3.8),.95*PX,0,7);x.fill();x.globalAlpha=1;
      if(kind==='睫'){x.strokeStyle=ink;x.lineWidth=.9*PX;x.lineCap='round';for(const[q,w]of[[3.4,3.4],[4.2,1.2]]){x.beginPath();x.moveTo(X(a+s*4),Y(e+w+.8));x.lineTo(X(a+s*(q+3.6)),Y(e+w+3));x.stroke()}}}
    x.strokeStyle='rgba(104,62,44,.85)';x.lineWidth=1.25*PX;x.lineCap='round';x.beginPath();x.arc(X(a+s*.5),Y(e+3.6),9.8*PX,Math.PI*1.36,Math.PI*1.64);x.stroke()}
  x.strokeStyle='#8a3b34';x.lineWidth=1.05*PX;x.lineCap='round';const my=-20;
  if(kind==='開'||st==='open'){x.fillStyle='#8f3434';x.beginPath();x.moveTo(X(-5),Y(my+1.5));x.quadraticCurveTo(X(0),Y(my+2.2),X(5),Y(my+1.5));x.bezierCurveTo(X(4.6),Y(my-8),X(-4.6),Y(my-8),X(-5),Y(my+1.5));x.fill();x.save();x.clip();x.fillStyle='#ff8c86';x.beginPath();x.ellipse(X(0),Y(my-5.4),3.4*PX,2.6*PX,0,0,7);x.fill();x.restore()}
  else if(kind==='貓'){for(const s of[-1,1]){x.beginPath();x.arc(X(s*2.3),Y(my+1),2.3*PX,.1,Math.PI-.1);x.stroke()}}
  else{x.beginPath();x.arc(X(0),Y(my+4.5),6*PX,Math.PI*.27,Math.PI*.73);x.stroke()}
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;return t}
const TX={};export function face(c,kind){const n=26,m=20,p=[],uv=[],nn=[],id=[];const pv=c.g.head.position;
  for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){const a=(A0+(A1-A0)*i/n)*Math.PI/180,e=(E0+(E1-E0)*j/m)*Math.PI/180,d=[Math.sin(a)*Math.cos(e),Math.sin(e),Math.cos(a)*Math.cos(e)],s=1.006;p.push(d[0]*CR[0]*s+CC[0]-pv.x,d[1]*CR[1]*s+CC[1]-pv.y,d[2]*CR[2]*s+CC[2]-pv.z);const q=new T.Vector3(d[0]/CR[0],d[1]/CR[1],d[2]/CR[2]).normalize();nn.push(q.x,q.y,q.z);uv.push(i/n,j/m)}
  for(let j=0;j<m;j++)for(let i=0;i<n;i++){const a=j*(n+1)+i;id.push(a,a+1,a+n+1,a+1,a+n+2,a+n+1)}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('normal',new T.Float32BufferAttribute(nn,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(id);
  c.tex=TX[kind]??={n:draw(kind),b:draw(kind,'blink'),o:draw(kind,'open')};
  const f=new T.Mesh(g,new T.MeshStandardMaterial({map:c.tex.n,transparent:true,roughness:.5,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));f.receiveShadow=true;f.renderOrder=2;c.g.head.add(f);c.face=f}
