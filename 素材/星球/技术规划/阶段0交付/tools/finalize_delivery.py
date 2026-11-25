from pathlib import Path
from datetime import datetime, timezone
import csv
import hashlib
import json
import re
import subprocess

OUT = Path(__file__).resolve().parents[1]
ROOT = next(p for p in OUT.parents if (p / 'package.json').exists())


def read(name):
    return json.loads((OUT / name).read_text())


def save(name, value):
    p=OUT/name;p.parent.mkdir(parents=True,exist_ok=True)
    p.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n')


def md(name, value):
    (OUT/name).write_text(value.strip()+'\n')


def csvfile(name, rows):
    with (OUT/name).open('w',newline='',encoding='utf-8-sig') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)


# Preserve declarations separately from actual on-disk installed versions.
lock=json.loads((ROOT/'package-lock.json').read_text())
versions={name:lock['packages'].get('node_modules/'+name,{}).get('version') for name in ['three','react','react-dom','vite','typescript','@capacitor/core','@capacitor/ios','@capacitor/android','@playwright/test','tailwindcss','@tailwindcss/vite','ajv']}
save('baseline/dependency-lock.json',{'scope':'package-lock resolved versions','versions':versions,'lockSha256':hashlib.sha256((ROOT/'package-lock.json').read_bytes()).hexdigest()})

audit=read('baseline/whitebox-audit.json')
loader=read('evidence/capabilities/whitebox-three-loader.json')
assert max(abs(a-b) for a,b in zip(audit['bboxMin'],loader['bboxMin']))<1e-5
assert max(abs(a-b) for a,b in zip(audit['bboxMax'],loader['bboxMax']))<1e-5
qa=read('evidence/qa/results-current.json')
regression=[]


def walk(suite):
    for spec in suite.get('specs',[]):
        for t in spec['tests']:
            result=t['results'][-1]
            regression.append({'caseId':'WEB-'+str(len(regression)+1).zfill(2),'platformScope':'桌面Chromium' if t['projectName']=='android-chromium' else '桌面WebKit',
                'title':spec['title'],'source':f"tests/web/{spec['file']}:{spec['line']}",'result':result['status'],
                'durationMs':result['duration'],'precondition':'项目测试账号/fixture与测试拦截器','expected':'现有测试断言成立',
                'evidence':'evidence/qa/results-current.json','futureGate':'阶段1和阶段6对应平台复验',
                'limitation':'配置名不是实机；协议/桥测试含模拟数据，不等于原生硬件或云服务验收'})
    for child in suite.get('suites',[]):walk(child)


for s in qa['suites']:walk(s)
assert len(regression)==34 and all(x['result']=='passed' for x in regression)
for ident,title,scope,status,evidence,limit in [
 ('IOS-NAV','首页/设置/商城/扫码/登录重启','iOS26.5模拟器','not_executed_runner_connection_failed','evidence/qa/ios-ui-summary.json','测试runner连接失败，不是页面断言通过或失败'),
 ('IOS-INPUT','猫咪点击与名字键盘布局','iOS26.5模拟器','not_executed_runner_connection_failed','evidence/qa/ios-ui-summary.json','测试runner未建立连接，未执行目标用例'),
 ('PHONE-IOS','指定iPhone13完整业务与持续性能','iPhone13','deferred_by_user','governance/user-decisions.json','用户要求设计较完整后连接'),
 ('PHONE-AND','指定小米14完整业务与持续性能','小米14','deferred_by_user','governance/user-decisions.json','SDK本轮不安装，手机不连接'),
 ('NEXT-RUNTIME','最新版ArkWeb完整业务与能力','HarmonyOS7目标模拟器','blocked_license','governance/user-decisions.json','未接受协议，未安装镜像或运行'),
 ('HW','真实水机扫码/BLE/配网与回执','真实手机与硬件','not_tested_hardware','qa/regression-scope.md','协议样例通过不等于端到端硬件通过'),
 ('CLOUD','云登录/支付/推送/传感器后端','实际服务','existing_boundary','qa/regression-scope.md','保留仓库原有未实现/未联调边界，不新增伪造通过')]:
    regression.append({'caseId':ident,'platformScope':scope,'title':title,'source':'现有业务/平台验证边界','result':status,'durationMs':'',
                       'precondition':'对应宿主、设备、权限或服务就绪','expected':'按总规划回归，无新增缺陷','evidence':evidence,'futureGate':'正式平台验收之前','limitation':limit})
csvfile('qa/regression-matrix.csv',regression)

home_path=OUT/'evidence/capabilities/desktop-home-baseline.json'
if home_path.exists():
    home=read('evidence/capabilities/desktop-home-baseline.json')
    csvfile('performance/desktop-home-supplement.csv',[{'scope':home['scope'],'device':'MacBookAir M2 8GB / in-app Chromium158','durationMs':home['durationMs'],
             'frames':home['frames'],'frameP50Ms':home['frameIntervalMs']['p50'],'frameP95Ms':home['frameIntervalMs']['p95'],
             'frameP99Ms':home['frameIntervalMs']['p99'],'cpuSubmissionP95Ms':home['cpuJsSubmissionMs']['p95'],
             'drawCallsMin':home['drawCalls']['minimum'],'drawCallsMax':home['drawCalls']['maximum'],
             'trianglesMin':home['triangles']['minimum'],'trianglesMax':home['triangles']['maximum'],
             'renderWidth':home['renderer']['width'],'renderHeight':home['renderer']['height'],'dpr':home['renderer']['pixelRatio'],
             'shadowsEnabled':home['renderer']['shadowMapEnabled'],'phoneAcceptance':False,
             'evidence':'evidence/capabilities/desktop-home-baseline.json','limitations':'30秒空闲采样；当前旧程序化场景；非手机/非未来毛绒性能，非GPU/RSS测量'}])

compat=list(csv.DictReader((OUT/'platform/compatibility-matrix.csv').open(encoding='utf-8-sig')))
for x in compat:
    if x['scope']=='模拟器' and x['platform']=='iOS':
        x['status']='not_measured_runner_connection_failed'
        x['evidence']='evidence/qa/ios-ui-summary.json'
        x['limitations']='构建、安装和进程启动通过；UI自动化未连接，未据此证明各项运行能力'
probe=OUT/'evidence/capabilities/desktop-browser-probe.json'
if probe.exists():
    p=read('evidence/capabilities/desktop-browser-probe.json')
    for key in ['webgl2','wasm','worker']:
        compat.append({'platform':'桌面','device':'MacBookAir M2 / in-app Chromium158','scope':'HTTP浏览器补充预检','checkId':key,'check':key,
                       'status':'passed' if p[key] else 'failed','measuredValue':str(p[key]),'evidence':'evidence/capabilities/desktop-browser-probe.json',
                       'fallback':'按具体宿主另测','limitations':'不替代WKWebView/Android WebView/ArkWeb；压缩扩展出现不等于KTX2实际转码通过'})
csvfile('platform/compatibility-matrix.csv',compat)

risks=[]
for ident,fact,impact,severity,owner,status,route,gate,evidence in [
 ('R01','Android SDK/adb缺失；用户暂不安装','Android APK构建/宿主验收','阻断该平台','用户后续决定安装；实施方执行','deferred_by_user','保留本地Java21；获同意后安装官方SDK36等并构建，不现在下载SDK','Android运行/正式适配之前','governance/user-decisions.json'),
 ('R02','最新NEXT模拟器需要协议；用户暂不同意','HarmonyOS7模拟器运行','阻断该平台','用户后续决定协议；实施方执行','deferred_by_user','已退出安装；以后明确同意才重启，不从其他路径绕过','最新版ArkWeb运行结论之前','evidence/build/harmony-image-list.log'),
 ('R03','现有API13镜像启动也要求软件服务协议，已退出','旧镜像兼容预检','阻断该项','用户后续决定；实施方执行','deferred_by_user','本轮仅保留HAP构建/包校验，不声称旧镜像运行通过','任何NEXT运行结论之前','platform/environment-readiness.md'),
 ('R04','iPhone13/小米14当前不连接，实际系统未知','手机FPS/内存/触控/后台','按用户延后','用户提供设备；实施方测试','deferred_by_user','设计较完整后连接，读取实际系统和内核；日期未承诺','手机性能/正式发布适配之前','governance/user-decisions.json'),
 ('R05','iOS XCTest runner无法连接模拟器设备服务','原生UI回归','阻断该测试','实施方','open','保留失败日志/xcresult；修复本机测试服务后复跑，不改变系统安全设置绕过','宣称原生UI回归通过之前','evidence/qa/ios-ui-summary.json'),
 ('R06','白模展开约237万三角面、59400线段，生产成本未优化','运行帧率/加载/内存','制作约束','3D制作/场景开发角色由实施方承担','open_for_phase1','保留白模；重拓扑、LOD、实例化、有限轮廓纤维；按固定镜头对比','阶段1小样和阶段2批量规格冻结前','baseline/whitebox-audit.json'),
 ('R07','GLB缺语义分区ID，UV/退化面需按对象分类处理','分区查询/材质/导航','制作约束','实施方','open_for_phase1','建立stable entity/region映射，不沿用临时mesh序号','阶段3完整星球验收前','baseline/reference-findings.md'),
 ('R08','图板06/21与原登记数量不同','造型数量','已处理','用户确认；实施方修订','closed','已改66款；保留原catalog快照和确认记录','本轮已关闭','governance/user-decisions.json'),
 ('R09','原白模预览灯光随相机移动','光照一致性','制作约束','实施方','open_for_phase1','新场景固定世界主光；不改白模原件或将旧阴影作为验收','阶段1动态光照验收前','spec/coordinates.md'),
 ('R10','原Web构建在Tailwind扫描阶段长时间超时','三端资源构建','已修复待持续监控','实施方','closed','将扫描限定src及index.html；本轮构建约5.47s、34Web用例通过','本轮已复验','evidence/build/web-build-scoped.json'),
 ('R11','预算为工程初值，未来近景毛绒和动态未测','质量/性能平衡','需小样校准','实施方','open_for_phase1','先运行代表球面小样；不据桌面旧首页60FPS承诺手机性能','批量模型规格冻结之前','performance/budgets.csv'),
 ('R12','HAP未签名；真实硬件/云能力有既有缺口','正式交付与原业务验证','发布边界','平台/业务角色后续落实','existing_boundary','按设备/服务条件分项验收；不把预检包当可发布成品','正式发布/硬件验收之前','qa/regression-scope.md'),
 ('R13','旧素材册两个页脚的变体数量未同步','资料口径','已说明','实施方','documented','当前制作依据66款台账，旧PDF图像仍有效；后续更新素材册时同步页脚','正式资产包附带资料之前','baseline/reference-findings.md'),
 ('R14','原生画面捕获服务返回ScreenCaptureKit错误','模拟器截图人工核对','本机证据限制','实施方','open','未调整屏幕录制权限；保留进程启动证据，不冒充页面已观察','原生画面人工验收之前','evidence/build/ios-app-launch.json')]:
    risks.append({'id':ident,'fact':fact,'impact':impact,'severity':severity,'owner':owner,'status':status,'resolution':route,'gate':gate,'dueDate':'按触发条件；无承诺日期','evidence':evidence})
csvfile('governance/risks-decisions.csv',risks)

md('platform/capability-runbook.md',r'''
# P0-11 能力验证操作说明

本轮已验证桌面HTTP环境中的WebGL2、WASM和Worker；GLTFLoader已在Node中加载完整白模并独立核对包围盒。它们不等同于实际手机宿主的GLB/GPU/压缩贴图验证。

`tools/home-baseline.html` 是仅供Vite开发服务使用的诊断入口，不加入正式首页或原生包导航。运行仓库的Vite服务后按相对URL打开该文件，先进入当前首页，再开始30秒采样；结果显示在页面。诊断通过Scene渲染回调观察当前首页，不改变生产代码。诊断页不代表生产配置或10分钟性能轨迹。

原生宿主复验步骤：记录系统与内核；加载同一版本GLB；对KTX2测试文件运行真实转码/上传并记录实际压缩格式；检查本地URL、MIME、CSP、WASM/Worker路径；测试触控取消、多指、后台与上下文恢复。设备或SDK未就绪的行保持未测。仅查询扩展名称不足以判定KTX2通过。

当前没有正式KTX2纹理包或已优化GLB，因此对应实物链路应在阶段1小样中补测。若回退PNG或未压缩模型，重新登记资源体积和内存，不能沿用压缩预算。
''')

md('governance/decision-register.md',r'''
# P0-13 已确认决策

1. 本期观察为整球与局部斜俯视近景，不包含猫咪第一人称地面探索。
2. iPhone13和小米14为用户指定设备；当前不连接，设计较完整后再实测。系统版本不能由机型唯一判断，待实际读取。
3. 小岛06、熔岩湖21均按A/B/C全部制作，总数由原登记62修正为66；造型图不重画，原清单快照保留。
4. NEXT当前不真机，目标为最新稳定系统的模拟器。官方版本与本机列表核对后，记录目标HarmonyOS7 / SDK26.0.0 Release，不采用26.0.1 Beta1替代稳定基线。
5. 用户暂不同意本次华为协议，最新镜像安装与现有旧镜像启动均已退出，不通过替代途径继续。
6. 用户暂不安装Android SDK；本轮只记录环境缺项，不下载或接受该SDK协议。

这些指示覆盖原计划“当前必须三端真机后才能推进”的预研门槛。允许在现有条件下继续共享资产和iOS/桌面小样工作；没有对应宿主/设备证据的项目保持未验收，不能宣称三端全部通过。具体日期未由用户承诺，不虚填排期。

工程规格中的镜头数值、密度、LOD和画质预算为可执行初始版本，阶段1通过实物小样校准；不再以任意设备缺席反复要求用户立即接手机。
''')

groups=[
 ('P0-01','范围与验收','已确认范围；工程数值初值','spec/scope-acceptance.md'),
 ('P0-02','三端设备表','型号与延后安排已确认；实际系统待读','platform/device-matrix.csv'),
 ('P0-03','构建与环境','Web/iOS模拟器/NEXT编译已通过；Android/NEXT运行待条件','platform/environment-readiness.md'),
 ('P0-04','资料版本与白模审计','文件/哈希/CPU加载与数值审计已完成；视觉/生产优化另验收','baseline/manifest.json;baseline/whitebox-audit.json;baseline/reference-findings.md'),
 ('P0-05','资产台账','34类66款逐图映射，尚未建模','assets/asset-inventory.csv'),
 ('P0-06','制作交付规范','工程基线已建立，阶段1校准','spec/asset-conventions.md'),
 ('P0-07','坐标相机','核对源预览与数值，6+38机位已配置','spec/coordinates.md;spec/cameras.json'),
 ('P0-08','运行数据合同','正常样例+12负例验证通过；实物几何后续验证','spec/runtime-contract.schema.json;spec/sample-scene.json;spec/runtime-contract.md'),
 ('P0-09','画质性能预算','三平台九档初始预算，手机性能未测','performance/budgets.csv'),
 ('P0-10','采样与基线','规程和30秒桌面补充实测齐备；手机按用户安排延后','performance/benchmark-protocol.md;performance/current-home-baseline.csv;performance/desktop-home-supplement.csv'),
 ('P0-11','兼容矩阵','桌面基础能力通过；原生大部分能力待验收','platform/compatibility-matrix.csv;platform/capability-runbook.md'),
 ('P0-12','业务回归','34Web用例通过；原生UI runner连接失败，硬件/云边界另列','qa/regression-matrix.csv;qa/regression-scope.md'),
 ('P0-13','风险与决策','用户6项决定与环境/制作风险已登记','governance/risks-decisions.csv;governance/user-decisions.json;governance/decision-register.md'),
 ('P0-14','评审移交','本报告与哈希索引齐备；无全部三端通过结论','PHASE0_REVIEW.md;deliverables-manifest.json')]
review='''# 阶段0执行与移交报告

版本1.0.0；2026-11-25。

## 结论

14组阶段0材料已形成可复查交付。设计范围与素材口径已建立；工程初始规范、坐标、数据合同、画质预算和测试规程齐备。当前可进入共享资产/球面小样预研，但本阶段不能标记“三端环境与运行验收全部通过”。

用户已明确将手机连接/真机测试延后，且本轮不安装Android SDK、不接受华为模拟器协议；对应项目按用户安排保留待办，不继续要求用户立即提供手机或绕过协议。

## 本轮完成并有证据的工作

- 6张整体图、1张地图、34类图板和白模重新计算哈希；有效R2图正确引用，原图/白模未改。
- 逐图核对后，经用户确认将小岛与熔岩湖的遗漏变体补齐，正式台账为34类66款。
- 白模GLB由数值审计和Three.js GLTFLoader独立加载：约110.8万定义面、236.9万实例展开面，4189个三角网格实例和1个线段对象；没有正式贴图、骨骼和动画。数值记录不代替生产渲染验收。
- 坐标以白模原点、海平面R=3为基准；候选树根径向误差接近零；6标准方向与38中间机位配置已生成。
- 修复Tailwind源码扫描范围造成的Web构建超时，生产构建成功；17份Web资源在三端宿主逐文件SHA-256一致。
- iOS模拟器App构建、安装和进程启动通过；NEXT本轮Release未签名HAP编译和包内资源/字节码/CRC校验通过。
- 桌面Chromium/WebKit现有回归34项通过；硬件协议6样例+11非法报文通过；场景合同1正常样例+12负例检查通过。
- 当前旧程序化首页30秒桌面采样和WebGL2/WASM/Worker能力探针已保存，明确不是手机或未来毛绒星球性能。

## 尚未通过或按安排延后

| 项目 | 本轮状态 | 影响 |
| --- | --- | --- |
| Android APK构建/运行 | 缺SDK，用户暂不安装 | 不能声称Android宿主已验证 |
| HarmonyOS7最新模拟器 | 用户未同意协议，未安装镜像 | 不能声称最新版ArkWeb已运行 |
| 现有API13鸿蒙模拟器 | 启动也要求协议，已退出 | 本轮没有NEXT运行证据 |
| iOS原生UI自动化 | runner无法连接模拟器测试服务；目标用例未执行 | 不能声称原生页面回归通过；不是页面断言失败结论 |
| iOS模拟器画面人工核验 | 本机捕获服务失败，未调整隐私设置绕过 | 进程启动证据与画面观察证据分开 |
| iPhone13/小米14实际系统与性能 | 用户要求后续再连接 | 不猜系统，不用桌面/模拟器替代 |
| 正式模型、KTX2实际转码、动态和导航 | 属阶段1及以后实物验收 | 合同样例通过不代表模型或玩法已完成 |

## 14组材料索引

| 编号 | 材料 | 当前状态 | 入口 |
| --- | --- | --- | --- |
'''
for ident,name,status,paths in groups:
    links=' / '.join(f'[{Path(p).name}]({p})' for p in paths.split(';'))
    review+=f'| {ident} | {name} | {status} | {links} |\n'
review+='''
## 阶段1移交

制作一颗低精度整球与代表性精细球面区域，优先引用grassland_a、broadleaf_a、cat_a、river_water_b及配对river_bed_b；生产规格与锚点按本包合同。弯河连接处、水波几何高度、树根径向和猫脚支撑需要真实运行验证。

检查区域位于画面中央、斜侧、轮廓边缘的连续变化，固定世界主光；包含点击与拖动互斥、双指缩放、区域聚焦、风场和水流。所有验收截图来自实际交付模型。

当前可按用户指示推进已就绪平台/共享资产预研；Android与NEXT环境未关闭前不宣称三端兼容或性能通过。三端性能预算保留为待小样校准的工程目标；正式发布前需对应设备证据。

## 复查与资源

从仓库根目录运行tools/audit_baseline.py（需NumPy/Pillow）、tools/load_whitebox.mjs、tools/validate_contract.mjs可复查核心资料与合同；调用前按报告读取工具版本，不自动重新下载SDK或接受协议。deliverables-manifest.json登记本包文件路径、字节数和哈希，不包含自身以避免循环校验。

本轮只修改src/index.css的构建扫描声明及共享宿主资源指纹；HomeScene、Home、App业务代码与Git HEAD字节哈希一致。没有开始正式建模、没有改动白模、没有接受被拒绝的协议、没有连接手机或发布应用。

下载的Temurin21安装在用户局部工具目录，没有更改全局JAVA_HOME；Playwright补齐官方测试浏览器。Android SDK没有安装。已启动的测试模拟器在本轮结束时恢复关闭，测试服务失败日志保留。
'''
md('PHASE0_REVIEW.md',review)

md('README.md','''# 阶段0交付

入口：[阶段0执行与移交报告](PHASE0_REVIEW.md)。本包包含14组材料、资产与代码版本基线、66变体台账、规范/Schema/相机、预算、测试记录和风险台账。

状态：资料与工程规格就绪；三端环境与运行验收部分未完成，具体以报告为准。手机、Android SDK和鸿蒙协议条件按用户指示延后，不将空白测量填为通过。

- [66变体台账](assets/asset-inventory.csv)
- [白模审计](baseline/reference-findings.md)
- [三端环境](platform/environment-readiness.md)
- [画质预算](performance/budgets.csv)
- [数据合同](spec/runtime-contract.md)
- [风险与决策](governance/risks-decisions.csv)

本目录中的GLB/源模型计划路径是后续交付规范，尚未制作的模型不会因出现在CSV/JSON中而被计为已交付。
''')

# Build evidence may include an ephemeral dev-server token in debug output; omit it.
for path in (OUT/'evidence/build').glob('*.log'):
    text=path.read_text(errors='replace')
    text=re.sub(r"(webSocketToken:\s*)'[^']*'",r"\1'[EPHEMERAL_TOKEN_REDACTED]'",text)
    path.write_text(text)
    jp=path.with_suffix('.json')
    if jp.exists():
        try:
            record=json.loads(jp.read_text())
            if 'logSha256' in record:
                record['logSha256']=hashlib.sha256(path.read_bytes()).hexdigest();save(str(jp.relative_to(OUT)),record)
        except (json.JSONDecodeError,UnicodeDecodeError):pass

# Include concrete generated evidence, while leaving the potentially large xcresult at its reported path.
items=[]
for path in sorted(OUT.rglob('*')):
    if not path.is_file() or path.name=='deliverables-manifest.json' or '__pycache__' in path.parts:continue
    data=path.read_bytes();items.append({'path':str(path.relative_to(OUT)),'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
save('deliverables-manifest.json',{'schemaVersion':'1.0.0','createdAtUTC':datetime.now(timezone.utc).isoformat(),
    'status':'baseline_ready_platform_acceptance_incomplete','categories':34,'variants':66,
    'groups':[{'id':i,'name':n,'status':s,'entryPaths':p.split(';')} for i,n,s,p in groups],
    'files':items,'excluded':['deliverables-manifest.json itself','external .build/phase0-ios-ui.xcresult (failure bundle)'],
    'note':'存在文件与实测通过是不同概念；逐组状态见PHASE0_REVIEW.md。'})
print(json.dumps({'groups':len(groups),'files':len(items),'status':'baseline_ready_platform_acceptance_incomplete','webTestsPassed':34,'variants':66},ensure_ascii=False))
