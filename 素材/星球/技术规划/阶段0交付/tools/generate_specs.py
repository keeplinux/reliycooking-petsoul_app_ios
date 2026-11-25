"""Generate phase-0 specifications from audited references and explicit decisions."""
from pathlib import Path
from collections import OrderedDict
import csv
import hashlib
import json
import math
import subprocess

OUT = Path(__file__).resolve().parents[1]
ROOT = next(p for p in OUT.parents if (p / 'package.json').exists())
CAT = ROOT / '素材/星球/元素素材/图示审核'
catalog = json.loads((CAT / 'catalog.json').read_text())
audit = json.loads((OUT / 'baseline/whitebox-audit.json').read_text())
DATE = '2026-11-25'


def md(name, content):
    p = OUT / name;p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(content.strip() + '\n')


def js(name, value):
    p = OUT / name;p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')


def table(name, rows):
    p = OUT / name;p.parent.mkdir(parents=True, exist_ok=True)
    with p.open('w', newline='', encoding='utf-8-sig') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)


names = {
 '01':('grassland',['草原地块']), '02':('grass_slope',['低草丘','长缓坡']), '03':('desert',['颗粒沙漠地块']),
 '04':('sand_dune',['低弯月沙丘','长沙丘脊']), '05':('shore',['草地岸线','沙滩岸线','岩石岸线']),
 '06':('island',['A款小岛','B款小岛','C款小岛']), '07':('broadleaf',['高大分枝树','中型圆冠树','矮宽冠树']),
 '08':('palm',['直干棕榈','弯干棕榈']), '09':('shrub',['紧凑灌木','横向灌木']),
 '10':('grass_clump',['短绒草丛','长叶草丛','放射草丛']), '11':('flower',['白花','粉花']),
 '12':('flower_cluster',['白花草簇','粉花草簇','黄花草簇']), '13':('rock',['圆石','扁平石','立石']),
 '14':('rock_cluster',['三石组合','河岸长石组']), '15':('climb_mountain',['单峰攀爬山','双峰攀爬山']),
 '16':('river_water',['直河水面','弯河水面','S形河水面']), '17':('river_bed',['直河床岸','弯河床岸','S形河床岸']),
 '18':('estuary',['入海口']), '19':('ocean_shell',['海洋球壳']), '20':('volcano',['小型火山山体']),
 '21':('lava_lake',['A款熔岩湖','B款熔岩湖','C款熔岩湖']), '22':('lava_flow',['短熔岩流','长熔岩流','Y形熔岩流']),
 '23':('volcanic_rock',['A款火山岩','B款火山岩','C款火山岩']), '24':('north_cap',['北极冰盖']),
 '25':('south_cap',['南极冰盖']), '26':('ice_floe',['大浮冰','中浮冰','小浮冰']),
 '27':('glacier_detail',['冰川断面','冰脊']), '28':('bridge',['木桥']), '29':('cat_den',['树洞猫窝']),
 '30':('cat_perch',['木质猫爬架']), '31':('cat',['猫咪基础模型']),
 '32':('cloud_cumulus',['团簇云']), '33':('cloud_layered',['层叠云']), '34':('cloud_wispy',['细长卷云'])}
rows = []
for a in catalog['assets']:
    slug, variants = names[a['id']]
    assert len(variants) == a['variants']
    number = int(a['id'])
    if number <= 6: kind='terrain';faces=6000;lod='LOD0/1，整球远景可合并';height='0.02–0.25R'
    elif number <= 12:kind='vegetation';faces=2500 if number in [7,8] else 600;lod='LOD0/1/2，分区实例化';height='0.02–0.16R'
    elif number <= 15:kind='rock';faces=5000 if number==15 else 1200;lod='LOD0/1，远景合并';height='0.03–0.18R'
    elif number <= 19:kind='water';faces=10000 if number==19 else 2000;lod='按波面细分档位';height='海平面/河床高度查询'
    elif number <= 23:kind='lava';faces=6000 if number==20 else 2000;lod='LOD0/1';height='0.01–0.15R'
    elif number <= 27:kind='ice';faces=10000 if number in [24,25] else 2000;lod='LOD0/1';height='贴合已确认白模'
    elif number <= 30:kind='facility';faces=5000;lod='LOD0/1';height='0.05–0.16R'
    elif number == 31:kind='character';faces=10000;lod='LOD0/1，骨骼共享';height='0.06–0.10R'
    else:kind='cloud';faces=1800;lod='LOD0/1';height='离地≥0.08R，避开山体'
    for i, v in enumerate(variants):
        letter=chr(97+i);aid=slug+'_'+letter
        water=number in [5,16,18,19];lava=number in [21,22]
        dynamics='统一风场' if kind=='vegetation' else '骨骼状态机' if kind=='character' else '流向+波面+法线/泡沫' if water else '细胞熔岩+鼓泡' if lava else '缓慢漂移+形变' if kind=='cloud' else '静态'
        anchors='两端接点/桥面' if number==28 else '入口/休息点' if number==29 else '攀爬/站立/跳跃点' if number in [15,30] else '根部' if kind=='vegetation' else '河道入口/出口/边界' if number in [16,17,18] else '地表附着原点'
        nav='通行面+连接边' if number in [1,2,3,4,6,17,28] else '局部攀爬动作图' if number in [15,30] else '禁入边界' if number in [16,18,19,20,21,22] else '装饰/障碍代理，按布局启用'
        views='同字母全部视角' if len(variants)>1 else '全图的相同对象视角'
        if number==18:views='A正视/B俯视/C立体为同一模块视角'
        if number==19:views='A整体/B剖切/C材质细节为同一球壳表现'
        if number==31:views='主体多视角；底部A/B/C为皮肤，单独登记外观'
        rows.append({'categoryId':a['id'],'category':a['category'],'assetId':aid,'variant':letter.upper(),'name':v,
                     'board':str((CAT/a['file']).relative_to(ROOT)),'boardSha256':a['sha256'],'boardRevision':a.get('revision',1),
                     'panelMapping':views,'mappingStatus':'逐图人工核对；06/21数量已由用户确认','kind':kind,
                     'sourcePlanned':'source/'+slug+'/'+aid+'.blend','glbPlanned':'export/'+slug+'/'+aid+'.glb',
                     'sizeGuideline':height,'lod':lod,'lod0TriangleCeilingCandidate':faces,'materialSlotsCandidate':4 if number==31 else 3,
                     'textureEdgeCandidate':2048 if number in [19,24,25,31] else 1024,'animation':dynamics,
                     'clickProxy':'必需' if number in [15,28,29,30,31] else '区域级/实例ID，按需',
                     'anchors':anchors,'navigation':nav,'approvedArt':'通过','modelStatus':'未建模',
                     'technicalBudgetStatus':'工程初始上限，阶段1校准；不是实测','dependencies':'material.registry; sphere.surface; runtime-contract@1.0.0'})
assert len(rows)==66 and len({r['assetId'] for r in rows})==66
table('assets/asset-inventory.csv',rows)
js('assets/asset-id-index.json',{'schemaVersion':'1.0.0','categories':34,'variants':66,'assets':[{'id':r['assetId'],'name':r['name'],'categoryId':r['categoryId']} for r in rows],
                              'skins':{'cat_a':['orange_white','gray_white','calico']},'note':'皮肤、LOD和动画不计入66个造型变体。所有运行模型路径为计划路径，尚未交付。'})

table('platform/device-matrix.csv',[
 {'platform':'iOS','role':'用户指定实机/本期性能参考','device':'iPhone 13','osActual':'待连接读取','osEvidence':'历史配对记录27.0.1，非本轮当前核验','minimumSupportDeclared':'SPM iOS16；发布支持范围尚待运行验证','availability':'用户安排设计较完整后连接','acceptance':'本轮真机延后','owner':'用户提供设备；实施方测试','nextAction':'后续连接并读取型号/系统/内核，不按机型猜系统'},
 {'platform':'Android','role':'用户指定实机/本期性能参考','device':'小米14','osActual':'待连接读取','osEvidence':'用户确认型号，未读取系统','minimumSupportDeclared':'minSdk26，compile/target36；不等于性能覆盖承诺','availability':'当前不连接Mac','acceptance':'SDK与实机验收延后','owner':'用户提供设备；实施方测试','nextAction':'SDK安装需用户后续许可；连接后读取Android/HyperOS/WebView'},
 {'platform':'NEXT','role':'当前指定路线','device':'无实体机','osActual':'未测','osEvidence':'用户确认暂无，暂不真机','minimumSupportDeclared':'当前工程API12；拟最新稳定SDK26.0.0，现有代码目标未擅自升级','availability':'最新镜像安装协议暂未获同意','acceptance':'本轮目标为模拟器预检，尚未运行','owner':'用户决定协议；实施方执行','nextAction':'后续接受相关协议后安装HarmonyOS7稳定镜像；非当前用户必做项'},
 {'platform':'iOS','role':'本机预检模拟器','device':'iPhone17 Pro Simulator','osActual':'iOS26.5','osEvidence':'本轮xcodebuild destinations','minimumSupportDeclared':'模拟器不证明iPhone13性能','availability':'可启动','acceptance':'构建/功能预检','owner':'实施方','nextAction':'安装本轮构建，运行导航用例'},
 {'platform':'NEXT','role':'历史镜像预检候选','device':'Pura X View API13 Emulator','osActual':'镜像HarmonyOS5.0.1(13)，系统包5.0.0.112','osEvidence':'本轮镜像清单','minimumSupportDeclared':'非用户要求的最新版本','availability':'启动同样要求协议，已退出','acceptance':'本轮未运行','owner':'实施方','nextAction':'不绕过用户拒绝；保留构建证据'}])

md('spec/scope-acceptance.md',r'''
# P0-01 范围与验收基线

版本1.0.0；2026-11-25。用户已确认：34类66款；整球+局部斜俯视近景；iPhone13/小米14后续实测，当前不连接；NEXT当前采用模拟器且真机延后。

## 观察与密度

- 整球默认可视直径占短边约80%，允许70%–90%；保持相机aspect，模型只作统一缩放。图像中的自然地形凸起另计。
- 局部镜头以区域为观察中心，初始设计覆盖约20°–45°球面范围，视线相对当地地面约35°–60°；不进入第一人称地面行走。
- 最近观察时相机与可见地形的安全间距至少0.15R；近景清晰范围由同一固定机位小样确定，不要求无限放大。
- 低/标准/高档最多同时更新3/4/8只可见猫；超出数量使用休息/低频逻辑，业务档案不丢失。
- 本期以6类设备锚位、最多12个场景设备实例作为工程测试规模；实际已绑定业务对象按ID映射，密度增加需重新测量。
- 以上镜头和密度是阶段0工程初值，用户已确认的范围不变；阶段1运行后校准数值并记版本，不将候选预算描述为性能已通过。

## 输入与行为

单指拖动转球；双指缩放；不允许页面滚动接管画布中的转球。CSS坐标位移累计超过8px，或出现多指/pointercancel，则取消本次点击。阈值按CSS像素计算，与设备像素比无关。

点击判定使用按下/抬起同一交互对象、非拖动、非多指的完整序列。区域聚焦0.6–0.9秒平滑过渡，可被新手势打断；减少动态模式禁用惯性与长镜头动画。点击被前景遮挡对象不穿透触发。

猫咪、设施和设备使用独立点击代理。点击猫咪/设备分别关联正确petId/deviceId；缺少映射时呈现明确占位/待录入反馈。树林/花草采用区域或实例级交互，不为每片草强制创建碰撞体。

猫可在草原、沙漠、许可林地通行；水面、火山与熔岩为禁区；桥面连接两岸；冰盖默认仅展示，冰区通行后续单列。攀爬仅走已配置动作锚点，不让球面寻路直接穿越陡壁。

## 美术、几何与光照

地理与轮廓依据白模，整体质感依据六视图，局部造型依据最新通过图板，地图用于命名与布局核对。保留局部森林、开阔草原/沙漠、背面无树、小火山、两极不规则冰盖。

树木上方向为球面径向，根部和猫脚贴合实际地形；球体模型不按视角拉伸。统一世界主方向光与柔和环境补光；主要方向性阴影由同一光源产生，熔岩采用自发光。

不通过情形：树随机朝向、漂浮/穿地、明显水面接缝、视角切换时物体跳变、泡沫大块化、纹理自带固定太阳投影、重复触发业务跳转。当前白模仅作结构基线，不直接要求其达到运行预算。

## 验收边界调整

按本轮用户要求，当前先完成资料、构建与可用模拟器预检。iPhone13/小米14真机和NEXT真机延后，不作为当前设计预研的阻断；真机性能和正式发布适配结论保持待验收。NEXT最新模拟器安装协议未接受，因此当前不能声称最新模拟器运行通过。
''')

md('spec/asset-conventions.md',r'''
# P0-06 资产制作与交付规范

版本1.0.0。总计34类66造型变体；资产ID见assets/asset-inventory.csv。源图为造型依据，路径不是已完成的模型资产。

## 文件与版本

`source/<class>/<assetId>.blend` 保存源模型和可编辑依赖；`export/<class>/<assetId>.glb` 为运行用资产；`textures/`、`config/`、`preview/`、`reports/`分别保存贴图、配置、真实运行预览与测量。清单使用相对路径、版本号、字节数和SHA-256。资源URL携带内容哈希；引用清单更新后校验缓存，不能只覆盖同名文件。

名称使用ASCII小写snake_case，变体a/b/c。造型、皮肤、LOD和动作分开版本管理。场景entityId持久稳定，不以临时mesh序号或数组下标替代业务关联。

## 几何、原点与尺度

源资产本地+Y上、+Z前；GLB右手坐标。Blender默认Z上须通过导出转换校验，禁止手工再转一遍。工程PU单位与导入后单位一一对应；源软件可按1单位建模，不推定星球真实天体尺寸。基准海平面R=3PU；几何源文件与场景实例缩放分开保存。

应用旋转和尺度；保留可解释的根节点。树/草原点位于根部，设施原点为支撑中心，水模块原点与连接口由元数据定义。只对实例做统一缩放；冰盖、火山遵从白模位置/轮廓。源模型允许合理形变，不能用非统一整球缩放纠正画面。

输出正常法线、必要UV、正确绕序；禁用无意义重叠面、非有限坐标、零面积面、未说明的负缩放与丢失依赖。曲面水/岸模块必须共享配对连接约定。审批轮廓不因拓扑优化被改变。

## 材质与贴图

BaseColor/Emissive采用sRGB；Normal、Roughness、Metallic、AO与蒙版采用线性数据。ORM通道R=AO/G=Roughness/B=Metallic；法线采用glTF约定并在Three.js中复验。非金属默认Metallic=0。

生产BaseColor不含文字、背景、太阳投影或高光；允许适度接触AO。毛绒用主体体积、纤维法线/粗糙度、适度sheen及有限近景纤维。草、树、水、砂、冰、熔岩分别调材质。纹理优先1024，重点角色/大地块可2048；是否提高以小样预算为依据。

KTX2及模型压缩必须随包提供兼容解码器，记录格式、转码结果和峰值内存。GLB负责通用几何/PBR/骨骼/形变，自定义着色器实现与配置由APP版本管理，不承诺任意GLB查看器复现所有风水效果。

## LOD与批次

按屏幕像素高度初始阈值：≥180px用LOD0，60–180px用LOD1，<60px用LOD2/批次；迟滞15%，避免来回抖动。变体台账给出候选上限，阶段1校准。大块冰盖、海洋和地形根据误差与镜头单独设阈值，不强制所有资产三级LOD。

按区域与材质实例化；点击通过instanceId映射稳定entityId。变形后更新边界，阴影深度/距离材质使用同一形变。裁剪、LOD和减少动态不得使可点击代理留在错误位置。

## 动画与元数据

猫共用基础骨骼，动作初始包含idle/walk/run/sleep/interact；移动由球面路径控制，动画原则上原地播放，避免双重根运动。drinking/climb/jump动作按设施需求追加；foot接触、入口和站立锚点清晰。

设施带交互代理、入口/站立锚点；桥带两端接口和通行面；河道带配对连接点与流向；禁区带区域边界。草丛不强制独立通行网格。不适用字段明确为空或省略，不能伪造锚点。

共享geometry/material/texture使用引用计数或所有权管理，删除一个实例不得释放其他实例共用资源。卸载时释放GPU资源、解码位图及Worker，移除事件/循环；上下文恢复重新建立必要资源。

每个变体交付标准视角前/后/左右/顶/斜视中适用项，保持同一模型和固定世界光；截图记录资产哈希、相机与APP版本。预览通过后才纳入正式场景配置。
''')

md('spec/coordinates.md',r'''
# P0-07 坐标与相机

版本1.0.0。白模六方向按钮明确+Z正面、-Z背面火山、+X右侧、-X左侧、+Y北极、-Y南极；见源whitebox-preview.html。导入变换初始为单位矩阵，不修改源模型。

原点[0,0,0]为结构中心，基础海平面R=3PU。审计第一地表网格半径约3.000–3.052PU，含起伏，不是严格等半径数学球。整场包围盒因树冠/地形不对称而偏移，不能将包围盒中心替代球心。现有APP程序化球半径2.4，生产场景改用统一配置R，禁止同时保留两套硬编码。

定义纬度lat为北正、经度lon自+Z朝+X为正：

`n=[cos(lat)*sin(lon), sin(lat), cos(lat)*cos(lon)]`

`p=center+(R+height)*n`。公式中的角度使用弧度；JSON字段明确命名latitudeDeg/longitudeDeg。经度归一化[-180,180)，北南极经度不影响位置；区域边界跨日期线采用连续球面表示。

树根放在地形采样高度，up=n。对象+Z前向投影到切平面，退化时使用稳定备用切向；构造正交基/quaternion，不能用随机Euler角冒充径向。猫脚采样地形法线/支撑面并保持身体稳定，桥面高度优先于下方水/地表。

高度查询输入星球空间射线/方向及过滤掩码，输出regionId/entityId、位置、高度、surfaceNormal、radialUp、walkable、supportType。海水/云不能抢占地表支撑查询。没有命中时返回明确miss，不返回随机点。

运行时星球根旋转后，在世界空间执行点击，再转换回星球空间查询。固定世界主光不随相机移动；现有白模预览灯光跟随相机，只用于结构观察，其阴影不作为新场景的光照验收基线。

标准正交相机和38个中间采样见cameras.json，适用于1:1结构检查；APP透视机位另列，不要求正交图和透视图逐像素重合。top/bottom的up显式固定，避免极点翻转。标准检查背景和灯光固定，画幅宽高比不变。
''')
cameras=[]
for ident,pos,up in [('front',[0,0,16],[0,1,0]),('right',[16,0,0],[0,1,0]),('back',[0,0,-16],[0,1,0]),('left',[-16,0,0],[0,1,0]),('north',[0,16,0],[0,0,-1]),('south',[0,-16,0],[0,0,1])]:
    cameras.append({'id':ident,'projection':'orthographic','position':pos,'target':[0,0,0],'up':up,'verticalSpanPU':9.4,'aspect':1,'nearPU':.1,'farPU':80,'planetQuaternion':[0,0,0,1]})
samples=[]
for lat in [-60,0,60]:
 for lon in range(0,360,30):
  a,b=math.radians(lat),math.radians(lon);samples.append({'id':f'lat{lat}_lon{lon}','latitudeDeg':lat,'longitudeDeg':lon if lon<180 else lon-360,'position':[16*math.cos(a)*math.sin(b),16*math.sin(a),16*math.cos(a)*math.cos(b)],'up':[0,1,0]})
samples += [{'id':'pole_north','position':[0,16,0],'up':[0,0,-1]}, {'id':'pole_south','position':[0,-16,0],'up':[0,0,1]}]
js('spec/cameras.json',{'schemaVersion':'1.0.0','source':'whitebox-preview.html six-view definitions; fixed production lighting override',
                       'planet':{'center':[0,0,0],'seaRadiusPU':3,'importMatrixColumnMajor':[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]},
                       'standard':cameras,'intermediate':samples,'runtimeCandidate':{'projection':'perspective','fovDeg':42,'aspect':'actual viewport','nearPU':.03,'farPU':120,'defaultCamera':[0,6,7],'minimumGroundClearanceR':.15},
                       'light':{'space':'world','directionalPosition':[8,10,12],'target':[0,0,0],'cameraFollowing':False},'status':'坐标已核对源预览及数值审计；生产模型六视图运行截图待阶段1'})

budget=[]
for platform in ['iOS','Android','NEXT']:
 for tier,fps,pixel,tri,near,calls,tex,cpu,cats,shadow,grass in [('low',30,1.25,180000,300000,100,64,128,3,1024,.45),('standard',30,1.5,200000,400000,120,96,192,4,1024,.7),('high',60,2,300000,500000,160,128,256,8,2048,1)]:
  budget.append({'platform':platform,'tier':tier,'status':'初始工程预算，真机未测/小样待校准','targetFps':fps,
                 'frameP50MsMax':34 if fps==30 else 17,'frameP95MsMax':40 if fps==30 else 22,'frameP99MsMax':67 if fps==30 else 34,
                 'longFrameThresholdMs':67 if fps==30 else 34,'longFramePercentMax':1,'pixelRatioMax':pixel,
                 'renderLongEdgePxMax':1600 if tier=='low' else 2048 if tier=='standard' else 2560,
                 'trianglesOverviewMax':tri,'trianglesNearMax':near,'drawCallsAllPassesMax':calls,
                 'estimatedGpuTexturesMiBMax':tex,'estimatedDecodedAssetsCpuMiBMax':cpu,
                 'visibleActiveCatsMax':cats,'visibleDevicesMax':12,'shadowMapEdgePx':shadow,'grassDensityScale':grass,
                 'firstSceneTransferBytesMax':15000000,'cachedSceneReadyMsMax':2000,'coldSceneReadyMsMax':5000,
                 'loadingCondition':'本地已打包资源/清除资源缓存后；网络加载另记录带宽','continuousMinutes':10,
                 'sceneEnterExitCycles':10,'backgroundResumeCycles':5,'reducedMotion':'停止漂移/摆动/惯性，保留必要反馈',
                 'autoDowngrade':'连续5s帧时间P95超标降一档；60s稳定后才允许恢复；阈值小样校准'})
table('performance/budgets.csv',budget)
md('performance/benchmark-protocol.md',r'''
# P0-10 测量规程

版本1.0.0；候选预算见budgets.csv。当前手机按用户安排不连接，不产生虚构手机FPS/内存结果。

## 固定条件

每次记录应用Git/文件哈希、资源manifest、设备型号、实际系统/Web内核、渲染宽高和pixelRatio、画质档位、供电/热状态、采样工具、单次时长。随机种子固定20261125。测试账号使用项目已有测试数据，不使用生产账户。

场景基准4只活动猫、6类设备锚位、最多12设备实例，低档按配置限制；当前程序化首页真实对象数另登记，不能将候选密度填作已实测场景状态。

## 场景路线

1. 冷加载，等待sceneReady（所有首屏资源完成且至少渲染一帧）；记录失败和重试。
2. 默认整球空闲30s；先暖机10s后开始采样，加载编译峰值单独保留。
3. 经纬度0/90/180/-90各停留10s，北/南极各10s；保持固定世界主光。
4. 三片森林、河道、沙漠、火山、两极各局部近景10s，再回总览；路径配置未实现时标not_applicable_yet，不能调用不存在的接口冒充覆盖。
5. 点击猫/设施/设备，连续转球与缩放；操作脚本记录事件坐标/目标ID与取消序列。
6. 上述轨迹循环至连续10分钟；记录每分钟帧时间与内存，不以桌面结果替代手机。
7. 进入退出首页10次；前后台5次（后台30s）；记录资源峰值、恢复时间、事件/循环数量和持续增长趋势。

当前首页性能单独一组，使用已有相机/对象；未来样例与正式星球另建记录，不覆盖现有数据。

## 采样和判定

帧间隔记录P50/P95/P99、长帧率及总帧数；若主动限帧，标明目标周期，不将限帧等待视作CPU工作耗时。启动、着色器编译、稳态分别统计。平均FPS仅作辅助。

Three renderer统计须累计同一逻辑帧的所有pass，包括阴影；调用计数器重置规则写入采样报告。可见面数与模型定义总面数不同。GPU定时扩展不可用或disjoint时写unsupported，不以CPU计时代替GPU时间。

记录进程RSS和可归因场景资源估算，GPU纹理估算包含mipmap与转码格式，不用压缩文件体积替代。WKWebView的宿主/内容/GPU进程可能分离，工具可见范围必须说明。CPU和GPU可重叠，不简单相加。

上下文恢复、加载超时/缺失、切页和权限中断要有明确结果及日志。没有目标设备时填not_measured_by_user_schedule；平台协议或SDK缺失分别填blocked_license/blocked_environment，不填0或通过。
''')
table('performance/current-home-baseline.csv',[
 {'platform':p,'device':d,'scope':s,'systemActual':os,'fps':'','frameP95Ms':'','rssMiB':'','drawCalls':'','triangles':'','status':status,'evidence':e,'note':note}
 for p,d,s,os,status,e,note in [
 ('iOS','iPhone13','实机','待读取','deferred_by_user','governance/user-decisions.json','当前不连接，性能未测'),
 ('Android','小米14','实机','待读取','deferred_by_user','governance/user-decisions.json','SDK和设备均延后，不能由机型推定实际系统'),
 ('NEXT','无实体机','实机','未知','deferred_by_user','governance/user-decisions.json','用户当前采用模拟器路线'),
 ('iOS','iPhone17 Pro Simulator','功能预检','iOS26.5','not_performance_acceptance','evidence/build/ios-simulator-build.json','构建成功不代表手机性能；运行证据另附'),
 ('NEXT','HarmonyOS7 Emulator目标','模拟器','未运行','blocked_license','governance/user-decisions.json','用户暂不同意协议，最新镜像未安装')]])

md('platform/environment-readiness.md',r'''
# P0-03 环境就绪报告

2026-11-25，本轮实际执行；结果以evidence/build各JSON及log为证，不沿用历史测试作为本轮通过。

## 已核验环境

- Node 22.22.3、npm10.9.8；依赖实际安装Three0.186.1、React19.2.6、Vite8.0.11、Capacitor8.3.3、Playwright1.64.1。锁文件单列哈希。
- Xcode26.6（17F113），iOS26.5模拟器可用；本轮App模拟器构建成功。iPhone13历史配对但当前未连接，用户要求延后。
- DevEco26.0、SDK26.0.0.105 Release/API26存在，JBR25.0.2。工程compatible/target仍API12，没有擅自改变正式工程目标。
- 系统java_home只有Java8；DevEco内置Java25不作为现有Gradle8.14.3的默认兼容方案。本轮从Adoptium官方获取并校验Temurin21，安装在用户局部工具目录，未修改全局JAVA_HOME。
- Android SDK/adb常规位置及PATH未找到；用户明确暂不安装，不接受SDK协议、不下载Android SDK、不创建虚假构建产物。

## 构建问题与修复

原Web构建在transform阶段600秒超时；debug和单线程复验仍超时。采样定位在Tailwind oxide候选提取；仓库新增大体积参考资料/模型目录并未排除在默认扫描之外。

将src/index.css的Tailwind入口限定source(".")并显式加入../index.html，保持APP源码类名覆盖，排除美术/输出/报告扫描。npm run build本轮约5.47秒完成，Vite报告编译约564ms。页面/业务逻辑未改；回归结果独立记录，不能只因构建成功宣称视觉完全一致。

本轮构建提醒主JS块约1.414MB（gzip约408KB）；后续按场景拆包。所有三端宿主的17个共享Web文件已用原校验脚本验证SHA-256一致。

## 平台边界与解决路径

| 平台 | 当前结论 | 后续路径/负责人 | 截止关卡 |
| --- | --- | --- | --- |
| iOS | 本轮模拟器构建通过；真机按用户安排延后 | 用户在设计较完整后连接iPhone13；实施方读取系统、安装与实测 | 宣称iPhone13性能通过之前 |
| Android | 本轮SDK缺失；未编译APK，用户暂不安装 | 用户以后授权SDK许可/安装，实施方补Platform36、BuildTools与adb，再接小米14 | Android宿主/性能验收之前 |
| NEXT最新稳定模拟器 | 官方稳定开发套件26.0.0；模拟器清单显示HarmonyOS7.0.0(26.0.0) Release / 7.0.0.107，未下载 | 安装器要求SDK协议，用户拒绝，已输入n退出；未来由用户决定，实施方不能绕过 | 最新版宿主运行结论之前 |
| NEXT现有API13模拟器 | 镜像存在，但启动同样要求软件服务协议，已输入n退出，本轮未运行 | 协议条件未解决前只保留构建/静态证据 | 该模拟器运行结论之前 |

HAP构建通过不等于已签名安装。Release包未配置signingConfig；真实NEXT设备、相机/扫码/BLE和持续性能未验收。禁止把未签名HAP写成可直接安装到手机的交付包。

本轮用户决定不安装Android SDK/不接受华为协议，因此这些项作为明确环境待办保留，不继续下载或尝试其他路径。无须用户现在连接手机；实际系统版本后续读取。

## 官方依据

- [华为开发套件版本](https://developer.huawei.com/consumer/cn/doc/harmonyos-releases/overview-allversion/)：26.0.0为推荐Release，26.0.1 Beta1是另一个尝鲜分支；核对日期2026-11-25。消费系统名与SDK号分别记录。
- [Gradle兼容矩阵](https://docs.gradle.org/current/userguide/compatibility.html)：本工程Wrapper8.14.3，采用独立Java21，不因DevEco自带Java25擅自升级Gradle。
- [Tailwind扫描范围](https://tailwindcss.com/docs/detecting-classes-in-source-files)：source()及@source用于显式限定源码。
- [Android命令行工具/许可](https://developer.android.com/studio#command-line-tools-only)：用户本轮未授权安装。
''')

md('baseline/reference-findings.md',f'''
# P0-04 基线审计结论

2026-11-25。原图文件全部重新计算SHA-256，34图板与原catalog哈希一致；六视图和地图7张单列，PDF仅作参考文件。白模SHA-256：`{audit['sourceSha256']}`。

## 白模实测统计

- GLB 2.0，生成器{audit['format']['generator']}，{audit['fileBytes']:,}字节，无外部资源依赖。
- {audit['nodeCount']:,}节点，{audit['meshDefinitions']:,}网格定义，{audit['meshNodeInstances']:,}网格实例节点。
- 网格定义三角面{audit['trianglesMeshDefinitions']:,}；按场景实例展开三角面{audit['trianglesExpandedInstances']:,}；线段另计{audit['lineSegmentsExpandedInstances']:,}。
- 第一地表网格半径约3.000–3.052PU；全场包围盒见JSON，不能将其中心替代球心。
- 无非有限位置数值；{audit['nearZeroAreaTrianglesMeshDefinitions']}个近零面积三角面；8个图元未带UV，其中线段等非贴图对象须按类型判断。
- 3个中性材质、0张贴图、0动画、0骨骼。现有白模尚不是正式毛绒资产包。
- 66组符合树结构特征的候选根节点，最大径向up误差约{audit['treeCandidateRadialCheck']['maxErrorDegrees']:.8f}度；属于结构模式识别，不代替所有对象的逐区域视觉验收。
- 450项几何/材质定义指纹重复，存在复用和实例化空间；draw calls尚未在真实渲染条件下测量，不能用4190实例节点数直接替代。

## 差异与处理

| 编号 | 事实 | 处理/状态 |
| --- | --- | --- |
| REF-01 | 原清单将小岛06、熔岩湖21各记1款，图板均含A/B/C | 用户确认全部制作；34类62修正为34类66；原catalog快照保留 |
| REF-02 | 旧素材册06/21页脚仍写1个变体，图片本身已经包含三款 | PDF图像仍为已通过美术参考；数量以本轮66款台账为准，不在此轮悄悄改写已交付PDF |
| REF-03 | 白模节点为mesh序号，缺森林/河道等稳定语义区域 | 阶段1建立样例区域ID，阶段3完成语义映射；不猜测节点含义 |
| REF-04 | 源预览灯光跟随相机 | 新运行场景固定世界主光；源预览只用于结构核对 |
| REF-05 | 白模展开约237万面且有线段纤维、重复定义、少量退化面 | 保留原件；后续重拓扑、LOD和实例化，按结构对照验收 |
| REF-06 | 入海口18的A/B/C标示正视/俯视/立体；海洋19分别整体/剖切/材质 | 各为1造型，不按字母自动扩为3款 |
| REF-07 | 猫31底部三种花色 | 登记皮肤，仍为1基础造型；图板个别视角站姿差异在建模时统一，不新增未确认造型 |
| REF-08 | 生成图不具严格多视图配准关系；地图与白模海岸未作像素投射校准 | 不将图板像素位置当三维测量；结构依据白模，差异在球面小样中对照 |

本轮不改动白模几何和已通过PNG。UV拉伸、全局穿插、同一动态光照下的外观仍需后续运行验收；数值审计未声称证明这些项目全部通过。
''')

checks = [('webgl2','WebGL2创建/渲染'),('glb','GLB加载'),('ktx2','KTX2转码+实际GPU格式'),('wasm','WASM解码依赖'),('worker','Worker创建/资源URL'),('local_resources','宿主本地URL/MIME/CSP'),('pointer','触控/多指/pointercancel'),('visibility','后台暂停/恢复'),('context_restore','上下文丢失/恢复'),('frame_memory','帧时间/资源/内存采样')]
compat=[]
for platform,device,scope,status in [('iOS','iPhone13','实机','deferred_by_user'),('Android','小米14','实机','blocked_sdk_and_deferred_device'),('NEXT','HarmonyOS7模拟器','模拟器','blocked_license'),('iOS','iPhone17Pro模拟器','模拟器','pending_runtime_probe')]:
 for cid,name in checks:
  compat.append({'platform':platform,'device':device,'scope':scope,'checkId':cid,'check':name,'status':status,'measuredValue':'','evidence':'governance/user-decisions.json' if status!='pending_runtime_probe' else 'evidence/build/ios-simulator-build.json','fallback':'压缩纹理失败可用有限PNG；须重算显存/包体' if cid=='ktx2' else '按问题登记，不以桌面浏览器结果替代宿主','limitations':'构建成功不等于此能力已运行；后续补证据'})
table('platform/compatibility-matrix.csv',compat)

md('qa/regression-scope.md',r'''
# P0-12 回归口径

现有tests/web为桌面Chromium/WebKit自动化，名称中的android-chromium/ios-webkit是浏览器测试配置，不是手机或实际Capacitor宿主。测试通过只能写对应Web用例通过。

首轮运行因Chromium版本未安装停止，5个非浏览器/合同用例通过，3个启动失败，26项未执行；这是测试环境缺项，不认定为业务逻辑失败。补充官方测试浏览器后再独立执行完整回归，保留两轮结果。

tests/ios为已有XCUITest，采用iOS模拟器真实Capacitor/WKWebView宿主。若有跳过或失败，逐项列出，不能仅凭测试进程退出码宣称所有路径覆盖。NEXT本轮因用户未接受协议没有实际运行；Android本轮缺SDK。

云登录、支付、推送、真实设备回执等仓库已有实现边界保留。硬件协议样例通过不等于真实蓝牙/水机联调通过。UI测试采用原有测试账号，不把模拟配网结果冒充真实绑定。
''')

print('Generated 66-row inventory, 9-tier budgets, coordinates/cameras, platform matrices and baseline specifications.')
