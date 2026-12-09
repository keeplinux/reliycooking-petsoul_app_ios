import * as T from 'three'

// Coordinates are in body lengths, with the head pointing along local +Z.
function fishShape(koi: boolean, variety: number) {
  const pos: number[] = [], colors: number[] = [], uvs: number[] = [], skin: number[] = [], indices: number[] = []
  const pearl = new T.Color(koi ? '#ebe3cb' : '#b8d3d3')
  const dorsal = new T.Color(koi ? '#a0957d' : '#487a96')
  const ink = new T.Color(variety === 0 ? '#d44422' : variety === 1 ? '#d7aa55' : '#3e4b58')
  const tint = new T.Color()
  function vertex(x: number, y: number, z: number, u: number, v: number, part: number, c: T.Color) {
    pos.push(x,y,z); colors.push(c.r,c.g,c.b); uvs.push(u,v); skin.push(part)
    return skin.length - 1
  }
  const rings = 32, segments = 24
  const girth = koi ? .115 : .071
  for (let i=0; i<=rings; i++) {
    const u = i/rings, z = -.33 + .83*u
    const width = girth * (.21*(1-u) + Math.sin(Math.PI*u)**.62 * (.39+.92*u))
    for (let j=0; j<=segments; j++) {
      const v = j/segments, a = 2*Math.PI*v, back = Math.cos(a)
      tint.copy(pearl).lerp(dorsal, .45*Math.max(0,back))
      const island = Math.sin(16*u + .95*Math.sin(a)) + .65*Math.cos(3*a-7*u) + .36*Math.sin(26*u+3*a)
      if (koi) tint.lerp(ink,variety===1 ? .72+.24*back : T.MathUtils.smoothstep(island+.33*back,-.15,.16))
      vertex(width*Math.sin(a),width*1.08*back,z,u,v,variety+2,tint)
      if (i && j) {
        const d=skin.length-1, b=d-1, c=d-segments-1, a0=c-1
        indices.push(a0,b,c,c,b,d)
      }
    }
  }
  const fin = new T.Color(koi ? '#d3ba8c' : '#86aabd'), edge = new T.Color('#d5d4b5')
  function fan(root: number[], rim: number[][]) {
    const start=vertex(root[0],root[1],root[2],0,0,0,fin)
    rim.forEach(([x,y,z],i) => {
      vertex(x,y,z,i/(rim.length-1),1,0,edge)
      if(i) indices.push(start,start+i,start+i+1)
    })
  }
  fan([0,0,-.31], [[0,.018,-.33],[.015,.105,-.51],[.023,.065,-.50],[.036,0,-.445],[.024,-.06,-.50],[.015,-.101,-.51],[0,-.016,-.33]])
  fan([0,.07,.10], [[0,girth*.93,.23],[0,girth*1.65,.12],[0,girth*1.40,-.055],[0,girth*.53,-.20]])
  for (const sign of [-1,1]) {
    fan([sign*girth*.8,-.01,.20],[[sign*girth,-.012,.22],[sign*girth*1.45,-.019,.198],[sign*girth*1.78,-.025,.166],[sign*girth*1.99,-.035,.124],[sign*girth*2.04,-.043,.09],[sign*girth*1.96,-.047,.073],[sign*girth*1.72,-.042,.076],[sign*girth*1.26,-.032,.10]])
    fan([sign*girth*.68,-.028,-.06],[[sign*girth*.74,-.026,-.045],[sign*girth*1.36,-.05,-.15],[sign*girth*.83,-.046,-.13]])
    // Slightly domed eye against a pale iris ring.
    const x=sign*girth*.67, y=girth*.36, z=.376
    const eye=vertex(x+sign*.011,y+.003,z,0,0,-1,new T.Color('#131f22'))
    for(let j=0;j<=12;j++){
      const a=j*Math.PI/6
      vertex(x,y+.013*Math.cos(a),z+.019*Math.sin(a),0,0,-1,new T.Color('#8e8059'))
      if(j) indices.push(eye,eye+j,eye+j+1)
    }
  }
  const g=new T.BufferGeometry()
  g.setIndex(indices)
  for(const [name, values, size] of [['position',pos,3],['color',colors,3],['uv',uvs,2],['fishPart',skin,1]] as const)
    g.setAttribute(name,new T.Float32BufferAttribute(values,size))
  g.computeVertexNormals()
  return g
}

function fishFinish(time: {value: number}, flanks: T.Texture) {
  const m=new T.MeshPhysicalMaterial({vertexColors:true, side:T.DoubleSide, roughness:.34, clearcoat:.36, clearcoatRoughness:.27, iridescence:.24, iridescenceIOR:1.35})
  m.onBeforeCompile=shader=>{
    shader.uniforms.uFishFlanks={value:flanks}
    shader.uniforms.uFishTime=time
    shader.vertexShader='uniform float uFishTime; attribute float fishPart; varying float vPart; varying vec2 vSkin;\n'+shader.vertexShader
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vPart=fishPart; vSkin=uv;
      float flex=1.-smoothstep(-.51,.19,position.z);
      transformed.x += .071*flex*flex*sin(uFishTime*8.2-position.z*7.+instanceMatrix[3].x*23.);
    `)
    shader.fragmentShader='uniform sampler2D uFishFlanks; varying float vPart; varying vec2 vSkin;\n'+shader.fragmentShader
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      if(vPart>.5){
        // Bake the approved dorsal markings onto curved flanks. The belly uses the lighter base.
        float angle=6.2831853*vSkin.y;
        vec2 pigmentUv=vec2(vSkin.x,(vPart-.5 + .47*sin(angle))*.25);
        vec3 pigment=texture2D(uFishFlanks,pigmentUv).rgb;
        diffuseColor.rgb=mix(diffuseColor.rgb,pigment,.78*smoothstep(-.78,.18,cos(angle)));
        vec2 p=vSkin*vec2(32.,20.);
        float band=floor(p.y);
        float b=fract(p.y)-.5;
        float arc=abs(fract(p.x+.5*mod(band,2.)-.92*b*b)-.5);
        float aa=max(.012,fwidth(p.x)+fwidth(p.y)*.48);
        float scaleEdge=(1.-smoothstep(.025,.075+aa,arc))*(1.-smoothstep(.28,1.,aa));
        float head=1.-smoothstep(.76,.89,vSkin.x);
        diffuseColor.rgb *= 1.-.34*scaleEdge*head;
        diffuseColor.rgb += vec3(.085,.12,.13)*scaleEdge*head*smoothstep(-.2,.45,b);
      }else if(vPart>-.5){
        float rays=cos(vSkin.x/max(.02,vSkin.y)*83.)*vSkin.y;
        diffuseColor.rgb*=.90+.10*rays;
      }
    `)
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      if(vPart>.5){
        // Diffuse light scattered through the stream and pearly grazing reflections.
        float grazing=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),2.);
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.075,.103,.115);
        reflectedLight.indirectSpecular+=grazing*vec3(.033,.055,.068);
      }
    `)
  }
  return m
}

// Read channel stations directly from the water meshes. Sampling neighboring
// vertices keeps swimmers on the curved river, including when the planet turns.
export function createRiverFish(planet: T.Group, geometries: Set<T.BufferGeometry>, materials: Set<T.Material>, random=Math.random) {
  planet.updateWorldMatrix(true,true)
  const inverse=planet.matrixWorld.clone().invert()
  const stations=new Map<number,T.Vector3[]>()
  planet.traverse(o=>{
    if(!(o instanceof T.Mesh) || o.name!=='creek') return
    const matrix=new T.Matrix4().multiplyMatrices(inverse,o.matrixWorld)
    const {position,uv}=o.geometry.attributes
    for(let i=0;i<position.count;i++){
      const along=uv.getX(i)
      let row=stations.get(along)
      if(!row){row=[]; stations.set(along,row)}
      row[Math.round(uv.getY(i)*12)]=new T.Vector3().fromBufferAttribute(position,i).applyMatrix4(matrix)
    }
  })
  const rows=[...stations.entries()].sort((a,b)=>a[0]-b[0])
  if(rows.length<2) return
  const lo=rows[0][0], length=rows[rows.length-1][0]-lo
  const temp=new T.Vector3()
  function sample(along:number, across:number, out:T.Vector3) {
    let l=0,r=rows.length-1
    while(r-l>1){const m=(r+l)>>1; if(rows[m][0]<=along) l=m; else r=m}
    const col=across*12, j=Math.floor(col)
    const read=(row:T.Vector3[],v:T.Vector3)=>v.lerpVectors(row[j],row[j+1],col-j)
    read(rows[l][1],out)
    return out.lerp(read(rows[r][1],temp),(along-rows[l][0])/(rows[r][0]-rows[l][0]))
  }
  const flanks=new T.TextureLoader().load(new URL('./assets/river-fish-flanks.png',import.meta.url).href)
  flanks.colorSpace=T.SRGBColorSpace
  flanks.flipY=false
  const clock={value:0}, mat=fishFinish(clock,flanks); materials.add(mat)
  const batches=[10,1,1,1].map((count,k)=>{
    const shape=fishShape(k>0,k-1); geometries.add(shape)
    const mesh=new T.InstancedMesh(shape,mat,count)
    mesh.name=['silver-minnows','kohaku-koi','gold-koi','ink-koi'][k]
    mesh.frustumCulled=false; mesh.raycast=()=>{}; mesh.receiveShadow=true
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    planet.add(mesh)
    return {mesh,swimmers:Array.from({length:count},(_,i)=>({
      center:lo+length*(.14+.72*((k===0 ? (i+random())/count : (k-.75+.45*random())/3))),
      span:length*(.036+.06*random()), phase:random()*Math.PI*2, rate:.09+random()*.09,
      lane:.33+.34*random(), size:(k===0?.053:.091)*(.93+.14*random()),
    }))}
  })
  const pose=new T.Object3D(), ahead=new T.Vector3(), dir=new T.Vector3(), up=new T.Vector3(), right=new T.Vector3(), basis=new T.Matrix4()
  function update(t:number){
    clock.value=t
    for(const {mesh,swimmers} of batches){
      swimmers.forEach((s,i)=>{
        function at(time:number,v:T.Vector3){
          const a=time*s.rate+s.phase
          sample(s.center+s.span*(.72*Math.sin(a)+.28*Math.sin(.39*a+s.phase)),
            s.lane+.13*Math.cos(a)+.032*Math.sin(a*2.3+s.phase),v)
          return v.setLength(v.length()-.0115)
        }
        at(t,pose.position); at(t+.04,ahead)
        up.copy(pose.position).normalize()
        dir.subVectors(ahead,pose.position).projectOnPlane(up).normalize()
        right.crossVectors(up,dir).normalize()
        pose.quaternion.setFromRotationMatrix(basis.makeBasis(right,up,dir))
        pose.scale.setScalar(s.size); pose.updateMatrix(); mesh.setMatrixAt(i,pose.matrix)
      })
      mesh.instanceMatrix.needsUpdate=true
    }
  }
  update(0)
  const focus = new T.Vector3().setFromMatrixPosition(new T.Matrix4().fromArray(batches[1].mesh.instanceMatrix.array))
  return {update, focus, dispose:()=>{flanks.dispose(); batches.forEach(({mesh})=>mesh.dispose())}}
}
