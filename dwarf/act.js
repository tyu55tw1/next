const S=Math.sin,A=Math.abs,E=(a,b,t)=>{t=Math.min(1,Math.max(0,(t-a)/(b-a)));return t*t*(3-2*t)};
export const ACT={小麥:'把自己種進土裡',饅頭:'端著饅頭狂轉',嗷嗷:'追自己的尾巴',咪咪:'倒立走路',小海:'突然躺平',滴滴:'被雨傘帶著飛'};
export const ACTS=Object.values(ACT);
// c.root 是站的位置；動作只動 c.in 這一層
export function pose(c,act,t,k=0){const g=c.g,n=c.in;n.position.set(0,0,0);n.rotation.set(0,0,0);n.scale.set(1,1,1);for(const q in g)g[q].rotation.set(0,0,0);
  const bl=((t*1+k*.73)%3.1)<.13;c.face.material.map=bl?c.tex.b:c.tex.n;const br=S(t*3+k)*.014;n.scale.set(1-br*.5,1+br,1-br*.5);g.head.rotation.z=S(t*1.6+k)*.05;
  const aL=z=>g.armL.rotation.z=-z,aR=z=>g.armR.rotation.z=z;
  if(act==='wave'){n.position.y=Math.max(0,S(t*5+k))*.09;aL(1.9+S(t*12+k)*.3);if(c.name!=='小海')aR(.12+S(t*5+k)*.1);else g.armR.rotation.z=S(t*12+k)*.28;c.face.material.map=c.tex.o}
  if(act==='walk'){const q=t*9+k;g.legL.rotation.x=S(q)*.75;g.legR.rotation.x=-S(q)*.75;g.armL.rotation.x=-S(q)*.6;g.armR.rotation.x=S(q)*.35;n.position.y=A(S(q))*.06;n.rotation.z=S(q)*.05}
  if(act==='dance'){const q=t*7.5+k;n.position.y=A(S(q))*.13;n.rotation.z=S(q)*.13;n.rotation.y=S(q*.5)*.45;aL(1.2+S(q)*.8);aR(.5-S(q)*.4);g.legL.rotation.x=S(q)*.5;g.legR.rotation.x=-S(q)*.5;g.head.rotation.z=-S(q)*.17;c.face.material.map=c.tex.o}
  if(act==='把自己種進土裡'){const d=E(.2,.7,t)-E(1.7,1.9,t);n.rotation.y=E(.2,.7,t)*6.283;n.position.y=-.88*d+(t>1.8?S(Math.min(1,(t-1.8)/.5)*3.14)*.5:0);aL(2.2*d);if(d>.95){n.rotation.z=S(t*14)*.1}if(t>1.8){aL(2.3);c.face.material.map=c.tex.o}}
  if(act==='端著饅頭狂轉'){n.rotation.y=t*t*5.2;g.armR.rotation.z=.25;aL(1.25);n.rotation.z=S(t*6)*.1;n.rotation.x=S(t*6+1.5)*.1;g.legL.rotation.x=.9*E(.2,.5,t)}
  if(act==='追自己的尾巴'){const q=t*7;n.rotation.y=-q*.95;n.position.set(S(-q*.95)*.2,A(S(q*2))*.07,Math.cos(q*.95)*.2);g.head.rotation.y=-.45;g.armL.rotation.x=g.armR.rotation.x=-.9;g.legL.rotation.x=S(q*2)*.8;g.legR.rotation.x=-S(q*2)*.8;c.face.material.map=c.tex.o}
  if(act==='倒立走路'){const d=E(.1,.45,t)-E(2.05,2.35,t);n.rotation.z=3.1416*d;n.position.y=1.98*d+S(d*3.14)*.15;n.position.x=S((t-.4)*3)*.35*(d>.9?1:d);g.legL.rotation.z=-.45*d+S(t*13)*.2*d;g.legR.rotation.z=.45*d+S(t*13)*.2*d;g.legL.rotation.x=S(t*13)*.4*d;g.legR.rotation.x=-S(t*13)*.4*d;aL(1.9*d);aR(1.5*d)}
  if(act==='突然躺平'){const d=E(.35,.62,t)-E(2.0,2.3,t);n.rotation.y=.95*E(0,.3,t)*(1-E(2.05,2.35,t));n.rotation.x=-1.42*d;n.position.y=.5*d+(d>.9?Math.exp(-(t-.6)*6)*A(S((t-.6)*16))*.2:0);n.position.z=.3*d;aL(1.35*d);aR(-.3*d);g.legL.rotation.z=-.35*d;g.legR.rotation.z=.35*d;if(d>.9&&t>.9)c.face.material.map=c.tex.b}
  if(act==='被雨傘帶著飛'){const d=E(.25,1.1,t)-E(1.7,2.3,t);n.position.y=.72*d+S(t*5)*.07*d;n.position.x=S(t*2.2)*.3*d;n.rotation.z=.14*d+S(t*5)*.08*d;g.armR.rotation.z=.2*d;aL(1.1*d);g.legL.rotation.x=S(t*14)*.8*d;g.legR.rotation.x=-S(t*14)*.8*d;if(d>.2)c.face.material.map=c.tex.o}
  if(act==='jump'){aL(2.1);aR(.55);g.legL.rotation.x=-.5;g.legR.rotation.x=.45;c.face.material.map=c.tex.o}
  if(act==='sit'){g.legL.rotation.x=g.legR.rotation.x=-1.45;g.legL.rotation.z=-.12;g.legR.rotation.z=.12;aL(.35);n.rotation.z=S(t*2)*.03;g.head.rotation.y=S(t*.8+k)*.25}
  if(act==='slip'){const d=E(0,.25,t)-E(1.5,1.8,t);n.rotation.x=-1.45*d;n.position.y=.45*d+S(Math.min(1,t/.5)*3.14)*.6;aL(2.2*d);aR(.6*d);g.legL.rotation.x=-.9*d+S(t*16)*.3*d;g.legR.rotation.x=-.6*d-S(t*16)*.3*d;c.face.material.map=t>.5&&t<1.5?c.tex.b:c.tex.o}
  if(act==='hold'){aL(1.3);aR(.3)}
}
