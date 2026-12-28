# -*- coding: utf-8 -*-
"""PULSO AR  /  Arsenal de energia • Blender 5.3
Abra em Scripting > Open e pressione Alt+P. Cria uma cena nova e preserva as anteriores.
As seis coleções contêm controles independentes. F12 gera a prancha completa.
Desative a coleção ESTÚDIO para editar só os modelos. Eixo local +X aponta para a frente.
Designs de ficção para jogo, sem componentes funcionais.
"""
import bpy
from math import pi, sin, cos, radians, tau
from mathutils import Vector, Matrix, Euler
S=bpy.data.scenes.new('PULSO AR  /  Arsenal')
if bpy.context.window: bpy.context.window.scene=S
S.render.engine='CYCLES'
S.cycles.samples=10
S.cycles.max_bounces=4
S.cycles.use_denoising=True
S.render.resolution_x=1920
S.render.resolution_y=1950
S.render.resolution_percentage=100
S.render.film_transparent=False
S.unit_settings.system='NONE'
S.view_settings.view_transform='AgX'
try: S.view_settings.look='AgX - Medium High Contrast'
except TypeError: pass

def group(n):
    c=bpy.data.collections.new(n);S.collection.children.link(c)
    return c

def obj(n,data,p=(0,0,0),rot=None,par=None):
    o=bpy.data.objects.new(n,data);G.objects.link(o)
    o.parent=par;o.location=p
    if rot is not None:o.rotation_euler=rot
    if not data: o.empty_display_size=12
    return o

def mat(n,c,m=0,r=.32,l=0):
    t=bpy.data.materials.new(n)
    t.diffuse_color=(*c,1); t.metallic=m; t.roughness=r
    if bpy.app.version<(5,0,0): t.use_nodes=True
    b=t.node_tree.nodes.get('Principled BSDF')
    for k,v in [('Base Color',(*c,1)),('Metallic',m),('Roughness',r),('Coat Weight',.19 if m>.18 else .035),('Coat Roughness',.19)]:
        b.inputs[k].default_value=v
    if l:
        b.inputs['Emission Color'].default_value=(*c,1)
        b.inputs['Emission Strength'].default_value=l
    return t

ink=mat('Obsidiana',(.009,.014,.023),.32,.32)
grip=mat('Elastômero',(.026,.034,.049),.04,.56)
gun=mat('Titânio escuro',(.074,.1,.14),.66,.255)
al=mat('Aço acetinado',(.31,.385,.46),.81,.25)
white=mat('Porcelana',(.77,.85,.9),.23,.26)
pearl=mat('Neve',(.49,.58,.65),.4,.31)
gold=mat('Ouro solar',(.83,.412,.094),.81,.215)
copper=mat('Cobre',(.58,.16,.048),.74,.24)
red=mat('Vermelhão',(.78,.074,.025),.38,.28)
blue=mat('Azul abissal',(.021,.125,.365),.52,.26)
purple=mat('Ametista',(.16,.052,.315),.62,.25)
mint=mat('Esmalte menta',(.016,.41,.34),.34,.26)
COLORS=[(.012,1,.58),(.028,.54,1),(1,.126,.015),(.12,.88,1),(.61,.085,1),(1,.49,.044)]
NAMES=['Faísca','Íon','Vórtice','Prisma','Eclipse','Supernova']
KINDS=['Pistola de pulso','Rajada elétrica','Onda de choque','Feixe de precisão','Canhão de plasma','Explosão estelar']
SKINS=[white,blue,red,white,purple,gold]
LIGHTS=[mat(n+' / energia',c,.11,.21,3.3) for n,c in zip(NAMES,COLORS)]
X=(1,0,0); Z=(0,0,1)
FRONT=(pi/2,0,0)
def mesh(n,v,f,m,b=0,p=(0,0,0),rot=None,smooth=False):
    d=bpy.data.meshes.new(n);d.from_pydata(v,[],f);d.update()
    d.materials.append(m)
    o=obj(n,d,p,rot,R)
    if b or smooth:
        for q in d.polygons:q.use_smooth=True
    if b:
        u=o.modifiers.new('Quebra de luz','BEVEL')
        u.width=b;u.segments=3;u.limit_method='ANGLE';u.angle_limit=.53;u.harden_normals=True
        w=o.modifiers.new('Superfície','WEIGHTED_NORMAL');w.keep_sharp=True
    return o

def poly(pts,width,m,b=1.5,y=0,n='Painel'):
    # Contorno no plano XZ, com profundidade em Y.
    if sum(a[0]*c[1]-c[0]*a[1] for a,c in zip(pts,pts[1:]+pts[:1]))<0:pts=pts[::-1]
    k=len(pts)
    v=[(x,Y,z) for Y in (y-width/2,y+width/2) for x,z in pts]
    f=[tuple(range(k)),tuple(reversed(range(k,2*k)))]
    f += [(i,i+k,(i+1)%k+k,(i+1)%k) for i in range(k)]
    return mesh(n,v,f,m,min(b,width*.46))

def box(x,z,w,h,d,m,b=1.5,y=0,a=0,n='Módulo'):
    C=cos(radians(a));D=sin(radians(a))
    pts=[(x+i*C-j*D,z+j*C+i*D) for i,j in [(-w/2,-h/2),(w/2,-h/2),(w/2,h/2),(-w/2,h/2)]]
    return poly(pts,d,m,min(b,h*.45,w*.45),y,n)

def cyl(x,z,r,h,m,y=0,axis=X,b=.8,n=32,r2=None):
    v=[(rad*cos(tau*j/n),rad*sin(tau*j/n),k) for rad,k in [(r,-h/2),(r if r2==None else r2,h/2)] for j in range(n)]
    f=[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    f += [tuple(reversed(range(n))),tuple(range(n,2*n))]
    rot=Vector(Z).rotation_difference(Vector(axis)).to_euler()
    o=mesh('Anel',v,f,m,min(b,h*.4,r*.33),(x,y,z),rot,True)
    for i in [-1,-2]:o.data.polygons[i].use_smooth=False
    return o

def rim(x,z,r,t,m,y=0,axis=X):
    v=[];f=[];k=8;u=48
    for i in range(u):
        a=tau*i/u
        for j in range(k):
            h=tau*j/k;rr=r+t*cos(h)
            v.append((rr*cos(a),rr*sin(a),t*sin(h)))
            l=i*k+j;q=(i+1)%u*k+j
            f.append((l,q,q-j+(j+1)%k,l-j+(j+1)%k))
    return mesh('Halo',v,f,m,0,(x,y,z),Vector(Z).rotation_difference(Vector(axis)).to_euler(),True)

def sphere(x,z,r,m,y=0):
    n=32;k=16;v=[(0,0,-r)];f=[]
    for i in range(1,k):
        a=pi*i/k
        for j in range(n):
            t=tau*j/n;v.append((r*sin(a)*cos(t),r*sin(a)*sin(t),-r*cos(a)))
            p=(i-1)*n+1+j;q=p-j+(j+1)%n
            f.append((0,q,p) if i==1 else (p-n,q-n,q,p))
    v.append((0,0,r))
    for j in range(n):
        p=1+(k-2)*n+j;f.append((p,p-j+(j+1)%n,len(v)-1))
    return mesh('Singularidade',v,f,m,0,(x,y,z),smooth=True)

def text(txt,x,z,y,size,m,n='Gravação',rot=FRONT,spacing=1.1):
    d=bpy.data.curves.new(n,'FONT')
    d.body=txt;d.align_x='CENTER';d.align_y='CENTER'
    d.size=size;d.space_character=spacing;d.extrude=.04;d.materials.append(m)
    return obj(txt,d,(x,y,z),rot,R)

def pair(pts,y,d,m,b=1.2):
    for s in [-1,1]:poly(pts,d,m,b,y*s)

def bolt(x,z,y,r=1.85):
    for s in [-1,1]:
        ax=(0,s,0)
        cyl(x,z,r,.84,al,s*y,ax,.18,16)
        cyl(x,z,r*.51,.24,ink,s*(y+.46),ax,.04,6)

def cell(x,z,y,r,trim=al):
    for s in [-1,1]:
        ax=(0,s,0)
        for rad,h,off,m in [(1,3,0,ink),(.91,2.3,2,trim),(.78,1.7,3,gun),(.58,1,4,ink),(.4,1.4,4.6,L)]:
            cyl(x,z,r*rad,h,m,s*(y+off),ax,.45)
        rim(x,z,r*.68,r*.062,L,s*(y+4),ax)
        for i in range(3):
            a=tau*i/3+pi*.5
            cyl(x+r*.82*cos(a),z+r*.82*sin(a),.75,.8,ink,s*(y+3),ax,.15,8)

def vents(x,z,y,num,gap,h,ang=24,glow=False):
    for s in [-1,1]:
        for i in range(num):
            X0=x+gap*i
            box(X0,z,3.8,h,1.8,ink,.8,s*y,ang)
            if glow:box(X0,z,1.55,h*.7,.7,L,.29,s*(y+.92),ang)
def handle(x,z=0,trim=gun):
    def shape(pts,d,m,b=2,y=0):poly([(x+u,z+v) for u,v in pts],d,m,b,y,'Empunhadura')
    shape([(-21,4),(18,4),(9,-21),(-4,-66),(1,-75),(-37,-75),(-36,-64),(-22,-18)],26,ink,3.4)
    for s in [-1,1]:
        shape([(-15,-18),(6,-20),(-7,-64),(-30,-64)],2.6,grip,1.15,13*s)
        for j in range(6):box(x-8-j*1.87,z-26-5.7*j,16,2.25,1.6,gun,.73,14.25*s,9)
    shape([(-38,-65),(-5,-65),(2,-75),(-1,-80),(-40,-80)],29,trim)
    for s in [-1,1]: box(x-19,z-71,20,2,1.25,L,.58,s*14.55)
    shape([(11,-10),(47,-11),(41,-27),(30,-36),(1,-36),(3,-30),(26,-30),(34,-24),(36,-15),(11,-15)],12,gun,1.45)
    shape([(12,-12),(20,-12),(17,-21),(20,-25),(14,-24),(12,-19)],9,al,1)
def stock(x,z=0,l=68,trim=gun):
    poly([(x+8,z+17),(x-l,z+15),(x-l-7,z-30),(x-l+5,z-32),(x-l+19,z-14),(x+4,z-9)],30,ink,3.1)
    poly([(x+8,z+15),(x-l+3,z+17),(x-l+2,z+3),(x-l+23,z-4),(x+2,z+5)],33,trim,2.3)
    box(x-l-2,z-7,10,52,35,grip,3,a=-8)
    for s in [-1,1]:
        box(x-l*.5,z+8,l*.58,3.7,2,ink,.8,s*16.55)
        box(x-l*.48,z+8,l*.45,1.65,.8,L,.32,s*17.55)
    bolt(x-l+9,z+10,17)
def muzzle(x,z,r,trim=al,y=0):
    for off,rad,h,m in [(-8,1.04,12,gun),(-3,1.07,3,trim),(0,.93,3,L),(5,1,8,ink),(9,.84,2,al),(10,.74,2,ink),(11,.45,1,L)]:
        cyl(x+off,z,r*rad,h,m,y)
    rim(x+11,z,r*.63,r*.05,L,y)
def sight(x,z):
    box(x,z,35,6,22,ink,1.9)
    for s in [-1,1]:
        box(x,z+10,14,19,4,gun,1.4,9*s,-15)
        box(x-7,z+11,2.5,12,2,L,.8,9*s,-15)
    box(x+3,z+20,15,4,22,al,1.5)
    box(x,z+6,3,6,2,L,.8)
def spine(x,z,length,y=0):
    box(x,z,length,6,14,ink,1.4,y)
    for i in range(int(length/7)-1):
        box(x-length*.5+6+i*7,z+3.4,4,3.3,16,gun,.67,y)
def mark(x,z,y,t=6,m=None):
    text('P / 0'+str(ID+1),x,z,-y-.18,t,m or white,spacing=1.16)
def display(x,z,w=29):
    box(x,z,5,16,w,gun,1.5)
    box(x-2.6,z,1.7,12,w-4,ink,.68)
    for i in range(5):
        box(x-3.5,z,.85,6.5,2.15,L,.3,(i-2)*3.7)


def faisca():
    handle(-32,0,gun)
    poly([(-63,11),(-54,20),(52,20),(65,8),(62,-11),(1,-14),(-8,-20),(-52,-17),(-64,-6)],32,gun,3.8)
    poly([(-62,4),(-59,18),(-49,24),(48,24),(62,13),(62,-2),(-20,-2),(-33,4)],35,white,2.4)
    pair([(-14,-3),(58,-3),(53,-11),(-5,-11)],16,3,ink)
    for s in [-1,1]:box(25,-6,48,2.65,1.5,L,.65,s*17.6)
    cell(-42,4,17,12)
    vents(26,12,17.55,4,6.4,13,22)
    mark(0,12,17.6,7,gun)
    box(-45,25,18,6,23,ink,1.3)
    box(41,25,7,6,8,mint,1)
    box(41,28,3,3,3,L,.6)
    display(-62,7,25); muzzle(65,7,11,al)
    bolt(54,8,17.6,1.4)
def ion():
    handle(-27,0,blue)
    stock(-53,6,43,gun)
    box(11,4,150,39,38,gun,4)
    poly([(-55,9),(-41,26),(39,26),(47,20),(94,20),(94,-1),(14,-1),(4,-12),(-51,-12)],41,blue,2.8)
    pair([(-48,15),(-39,23),(26,23),(16,12),(-25,12),(-34,5),(-48,5)],21,3,pearl)
    pair([(17,2),(29,15),(86,15),(86,2)],21,3,ink)
    for s in [-1,1]:
        for j in range(5):
            box(36+10*j,8,6,8,1.3,L,.58,22.6*s,-28)
    cell(-35,-1,21,10.7)
    mark(-6,17,22.7,6,gun)
    poly([(19,-9),(48,-9),(66,-57),(34,-57)],26,ink,3)
    pair([(26,-17),(44,-17),(55,-49),(39,-49)],13.3,2.4,blue)
    for s in [-1,1]:box(41,-33,4,26,1.7,L,.66,14.5*s,19)
    box(50,-57,35,8,32,gun,2)
    spine(6,28,62);sight(-18,33);muzzle(101,7,13,blue)
    display(-100,12,24);bolt(8,-4,21)
def vortice():
    handle(-57,-3,red);stock(-80,0,46,red)
    poly([(-86,27),(10,27),(36,14),(36,-27),(-74,-27),(-90,-9)],44,gun,4)
    poly([(-86,11),(-67,32),(15,32),(27,21),(5,4),(-21,4),(-37,-9),(-86,-9)],48,red,3.5)
    mark(-29,18,24.15,8)
    cell(-64,7,24,15,al)
    for z in (-13,15):
        cyl(71,z,15,115,ink)
        cyl(101,z,15.6,28,gun)
        for x in (92,101,110):cyl(x,z,16.5,3.5,copper)
        muzzle(128,z,14.6,red)
    poly([(2,23),(17,35),(74,35),(86,24),(86,-26),(71,-36),(11,-36),(-2,-21)],51,red,4)
    pair([(13,25),(77,25),(77,-16),(65,-26),(12,-26),(6,-15),(6,17)],25.5,4,ink)
    vents(22,0,27.7,5,10.3,39,-18,True)
    for x in (12,74):
        for z in (-28,28):bolt(x,z,25.6,1.65)
    box(119,1,10,65,42,gun,3)
    for s in [-1,1]:box(119,1,3,45,1.8,L,.82,21*s)
    spine(-31,34,67);sight(-38,39)
    display(-130,6)
def prisma():
    stock(-76,0,95,white);handle(-59,-2,white)
    box(-25,3,127,37,38,gun,3.8)
    poly([(-93,22),(29,22),(61,9),(53,-4),(-30,-7),(-46,-20),(-79,-16)],42,white,2.9)
    for s in [-1,1]:box(-27,3,55,3,1.4,L,.64,s*21.1)
    cell(-70,5,21,12,gun);mark(-28,13,21.14,7,gun)
    cyl(119,3,7.3,156,gun)
    cyl(104,3,5.2,112,L)
    for s in (-1,1):
        pts=[(18,4),(56,6),(136,7),(160,15),(64,21),(42,21)]
        poly([(x,3+s*z) for x,z in pts],24,white,1.85)
        for y in (-12,12):box(95,3+s*12,75,2.6,1.75,blue,.72,y,-s*2)
    for x in (53,63,155):
        cyl(x,3,18,6,gun);cyl(x+4,3,16,2,L)
    muzzle(195,3,12.5,al)
    for x in (-38,6):box(x,30,13,20,17,gun,1.8)
    cyl(-14,44,11.6,107,ink)
    for x,r,w,m in [(-65,15,14,gun),(-55,13,3,L),(-32,13,6,al),(-12,14,15,gun),(13,12.6,4,L),(34,17,26,white),(49,16,6,ink),(52,12,2,L)]:
        cyl(x,44,r,w,m)
    cyl(-73,44,12,3,ink);rim(-75,44,9,.84,L)
    cyl(-12,58,7,8,al,0,Z)
    display(-175,2,27)
def eclipse():
    handle(-73,-9,purple);stock(-100,0,57,purple)
    poly([(-109,22),(-87,39),(-21,39),(10,17),(14,-22),(-6,-36),(-96,-33),(-113,-14)],53,gun,5)
    poly([(-113,16),(-83,42),(-22,42),(4,27),(-17,6),(-46,6),(-72,-16),(-111,-9)],57,purple,3.8)
    cell(-83,9,29,20);mark(-42,24,28.85,8)
    vents(-51,-14,26.8,4,8,21,-30,True)
    cyl(92,2,26,156,ink)
    for i in range(5):
        x=21+i*22
        cyl(x,2,32,17,gun)
        cyl(x+9,2,31,4,L)
        rim(x,2,35,4.2,purple)
        rim(x+3,2,37,1.15,L)
    for s in [-1,1]:
        poly([(-27,2+s*25),(-8,2+s*48),(42,2+s*51),(99,2+s*38),(30,2+s*34)],43,purple,3.1)
        for y in (-22,22):box(26,2+s*42,59,3.4,2.8,al,1,y,-s*4)
    cyl(144,2,38,33,gun)
    cyl(135,2,41,10,purple)
    cyl(150,2,39,5,L)
    muzzle(172,2,32,purple)
    for i in range(6):
        a=tau*i/6
        o=box(153,2+40*cos(a),50,9,13,purple,2.6,40*sin(a))
        # Orientação radial das seis placas do emissor.
        M=Matrix.Translation((0,0,2)) @ Matrix.Rotation(-a,4,'X') @ Matrix.Translation((0,-40*sin(a),-2-40*cos(a)+40))
        o.data.transform(M)
    sight(-49,44);display(-159,6,27)
def supernova():
    handle(-100,-11,gold);stock(-125,-1,83,gold)
    poly([(-158,24),(-128,46),(-74,46),(-38,28),(-21,0),(-52,-38),(-132,-36),(-150,-16)],54,ink,4)
    pair([(-148,24),(-123,43),(-88,43),(-72,26),(-87,6),(-134,3)],27,5,gold,2)
    pair([(-135,-4),(-91,-1),(-81,-10),(-45,-18),(-55,-33),(-123,-32)],27,4,gun)
    cell(-118,17,30,16,gold);mark(-88,-19,29.3,8,gold)
    vents(-74,13,27,3,8,27,-29,True)
    # Núcleo estelar suspenso
    sphere(6,4,30,L)
    for s in [-1,1]:
        ax=(0,s,0)
        rim(6,4,42,6.3,gun,12*s,ax)
        rim(6,4,43,2,gold,18*s,ax)
        rim(6,4,36,1.6,L,17*s,ax)
        rim(6,4,24,2.35,gold,20*s,ax)
        for i in range(8):
            a=tau*i/8
            box(6+43*cos(a),4+43*sin(a),13,6,8,gold,1.6,20*s,i*45)
    for s in (-1,1):
        def wing(pts,d,m,b=2,y=0):
            poly([(x,4+s*z) for x,z in pts],d,m,b,y)
        wing([(-85,28),(-43,51),(36,50),(79,32),(139,26),(178,34),(126,46),(72,53),(20,60),(-52,61)],35,gun,2.4)
        wing([(-72,30),(-28,61),(52,63),(102,48),(64,35),(22,52),(-21,50),(-39,29)],44,gold,2.7)
        wing([(46,31),(72,60),(109,57),(175,41),(227,29),(184,18),(81,17)],43,ink,3)
        for y in [-22,22]:
            wing([(62,36),(79,54),(144,44),(211,29),(155,31),(96,39)],5,gold,1.5,y)
            wing([(87,24),(179,23),(155,28),(90,31)],4,L,1.1,y)
            wing([(-115,37),(-84,62),(-18,70),(-50,58)],6,gold,1.5,y)
        wing([(80,17),(184,18),(229,29),(183,30),(84,26)],28,gold,1.9)
        wing([(64,12),(172,11),(195,17),(80,21)],20,L,1.4)
    cyl(105,4,7,121,L);cyl(63,4,15,23,gun)
    for x in (84,113,142,171):rim(x,4,15,2.6,gold)
    for i in range(3):
        box(-176+i*12,18+i*4,7,19+i*8,25,gold,1.4,a=34)
    sight(-104,49);display(-212,5,26)


# Exposição. Posições e escalas abaixo controlam apenas a apresentação.
roots=[];collections=[]
for ID,fn in enumerate([faisca,ion,vortice,prisma,eclipse,supernova]):
    L=LIGHTS[ID]
    G=group('0%d   /   %s'%(ID+1,NAMES[ID].upper()));collections.append(G)
    R=obj('PULSO   /   '+NAMES[ID],None)
    roots.append(R)
    R['Nível']=ID+1;R['Classe']=KINDS[ID]
    fn()
    scale=[2.96,2.58,2.28,1.92,2.05,1.75][ID]
    R.scale=(scale,)*3
    R.rotation_euler=(.25,0,-.29)
    R.location=((-444 if ID%2==0 else 444)-[3,7,3,13,10,7][ID]*scale,0,552-551*(ID//2)+[8,-18,-25,-17,-31,-38][ID])
G=group('07   /   ESTÚDIO')
R=None
S.world=bpy.data.worlds.new('Luz ambiente')
if bpy.app.version<(5,0,0): S.world.use_nodes=True
bg=S.world.node_tree.nodes.get('Background')
bg.inputs['Color'].default_value=(.32,.4,.55,1)
bg.inputs['Strength'].default_value=.55
def light(n,p,power,color,w,h,at=(0,0,0)):
    d=bpy.data.lights.new(n,'AREA')
    d.shape='RECTANGLE';d.size=w;d.size_y=h
    d.energy=power;d.color=color
    o=obj(n,d,p)
    o.rotation_euler=(Vector(at)-Vector(p)).to_track_quat('-Z','Y').to_euler()
    return o
light('Difusor',(-650,-1300,1400),38000000,(1,.939,.87),1850,1050)
light('Rebatedor',(1600,-950,-150),20500000,(.68,.81,1),800,1750)
light('Contorno',(-880,220,1150),31000000,(.63,.8,1),1600,410)
light('Baixa',(-550,-800,-1550),15500000,(.71,.83,1),1200,400)
camera=bpy.data.cameras.new('Catálogo')
camera.type='ORTHO';camera.ortho_scale=1950;camera.clip_end=9000
S.camera=obj('Prancha',camera,(0,-3400,0),FRONT)
def flat(n,color,power=1):
    t=mat(n,color)
    t.cycles.emission_sampling='NONE'
    nt=t.node_tree;out=nt.nodes.get('Material Output')
    e=nt.nodes.new('ShaderNodeEmission');e.inputs[0].default_value=(*color,1);e.inputs[1].default_value=power
    nt.links.new(e.outputs[0],out.inputs[0])
    return t
bg0=flat('Azul noite',(.008,.014,.026))
bg1=flat('Painel azul',(.019,.032,.054))
line=flat('Linha',(.085,.128,.18))
ivory=flat('Texto',(.87,.95,1),1.6)
sub=flat('Legenda',(.45,.6,.74))
box(0,0,2100,2100,5,bg0,0,420)
def label(st,x,z,size,m,align='LEFT',spacing=1.07):
    o=text(st,x,z,-320,size,m,'Tipografia',spacing=spacing)
    o.data.align_x=align
    return o
label('PULSO',-873,858,79,ivory,spacing=1.22)
label('AR',-558,858,79,flat('Verde',(.03,.92,.54)),spacing=1.07)
label('ARSENAL   /   SÉRIE  01',868,871,30,ivory,'RIGHT',1.16)
label('PROGRESSÃO DE ENERGIA',868,823,19,sub,'RIGHT',1.28)
for i in range(6):
    x=(-444 if i%2==0 else 444);z=537-551*(i//2)
    accent=flat('Tom '+NAMES[i],COLORS[i],1.6)
    box(x,z-29,862,526,3,bg1,0,370)
    box(x-377,z+177,44,5,2,accent,0,-315)
    label('0%d'%(i+1),x-344,z+178,26,accent)
    label(NAMES[i].upper(),x-278,z+179,41,ivory,spacing=1.09)
    label(KINDS[i].upper(),x-396,z-246,22,sub,spacing=1.17)
    for j in range(6):box(x+224+j*30,z-246,23,7,1,accent if j<=i else line,0,-319)
if bpy.context.window:
    bpy.context.view_layer.update()
    bpy.context.view_layer.objects.active=roots[0]
    for a in bpy.context.screen.areas:
        if a.type=='VIEW_3D':
            v=a.spaces.active;v.clip_start=1;v.clip_end=10000
            v.overlay.show_overlays=False
            v.shading.type='SOLID';v.shading.color_type='MATERIAL';v.shading.show_cavity=True
            q=v.region_3d;q.view_distance=2200;q.view_location=(0,0,0)
            q.view_rotation=S.camera.rotation_euler.to_quaternion()
            q.view_perspective='CAMERA';q.view_camera_zoom=-6
print('PULSO AR • seis coleções criadas')

