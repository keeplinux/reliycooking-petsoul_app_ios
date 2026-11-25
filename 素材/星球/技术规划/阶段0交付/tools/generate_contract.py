from pathlib import Path
import json
import math

ROOT = Path(__file__).resolve().parents[1]


def obj(properties, required=None):
    return {'type': 'object', 'properties': properties, 'required': list(properties) if required is None else required, 'additionalProperties': False}


def arr(items, minimum=0):
    return {'type': 'array', 'items': items, 'minItems': minimum}


def ref(name):
    return {'$ref': '#/definitions/' + name}


identifier = {'type': 'string', 'pattern': '^[a-z][a-z0-9_:-]*$'}
string = {'type': 'string', 'minLength': 1}
number = {'type': 'number'}
nonnegative = {'type': 'number', 'minimum': 0}
vec3 = {'type': 'array', 'items': number, 'minItems': 3, 'maxItems': 3}
quat = {'type': 'array', 'items': number, 'minItems': 4, 'maxItems': 4}
geo = obj({'latitudeDeg': {'type': 'number', 'minimum': -90, 'maximum': 90},
           'longitudeDeg': {'type': 'number', 'minimum': -180, 'exclusiveMaximum': 180},
           'heightPU': number})
anchor = obj({'id': identifier, 'kind': {'enum': ['root', 'entry', 'rest', 'stand', 'river_in', 'river_out', 'bridge_end', 'climb']},
              'space': {'const': 'entity_local'}, 'positionPU': vec3, 'forward': vec3})
port = obj({'id': identifier, 'kind': {'enum': ['water', 'bank', 'walk']}, 'positionPU': vec3,
            'outward': vec3, 'widthPU': {'type': 'number', 'exclusiveMinimum': 0}, 'heightPU': number})
asset = obj({'id': identifier, 'variantId': identifier, 'categoryId': {'type': 'string', 'pattern': '^[0-9]{2}$'},
             'version': {'type': 'string', 'pattern': '^[0-9]+\\.[0-9]+\\.[0-9]+$'},
             'availability': {'enum': ['planned', 'available']}, 'uri': string,
             'sha256': {'type': 'string', 'pattern': '^[a-f0-9]{64}$'},
             'lods': arr(obj({'level': {'type': 'integer', 'minimum': 0, 'maximum': 3}, 'uri': string,
                              'minimumScreenHeightPx': nonnegative})),
             'materialIds': arr(identifier, 1), 'anchors': arr(anchor), 'ports': arr(port)},
            ['id', 'variantId', 'categoryId', 'version', 'availability', 'uri', 'lods', 'materialIds', 'anchors', 'ports'])
material = obj({'id': identifier, 'shader': {'enum': ['plush_pbr', 'grass_wind', 'water_flow', 'lava_cells', 'cloud_plush']},
                'version': string, 'parameters': obj({'roughness': {'type': 'number', 'minimum': 0, 'maximum': 1},
                    'windWeightMax': {'type': 'number', 'minimum': 0, 'maximum': 1},
                    'flowSpeedPUPerSecond': nonnegative, 'waveAmplitudePU': nonnegative,
                    'foamEnabled': {'type': 'boolean'}, 'bubbleAmplitudePU': nonnegative})})
entity = obj({'id': identifier, 'assetId': identifier, 'regionId': identifier, 'location': geo,
               'orientation': {'const': 'radial_up'}, 'yawDeg': number, 'uniformScale': {'type': 'number', 'exclusiveMinimum': 0},
               'instancingGroup': identifier,
               'interaction': obj({'kind': {'enum': ['none', 'region', 'cat', 'facility', 'device', 'water']},
                                   'collider': {'enum': ['none', 'sphere', 'box', 'capsule', 'proxy_mesh']},
                                   'proxyUri': string}, ['kind', 'collider']),
               'support': obj({'mode': {'enum': ['terrain', 'water', 'bridge', 'floating', 'fixed']}, 'anchorId': identifier}, ['mode']),
               'business': obj({'petId': string, 'deviceId': string}, []),
               'behavior': obj({'initialState': {'enum': ['idle', 'walk', 'sleep', 'static']}, 'navProfileId': identifier}, ['initialState'])},
              ['id', 'assetId', 'regionId', 'location', 'orientation', 'yawDeg', 'uniformScale', 'interaction', 'support'])
region = obj({'id': identifier, 'biome': {'enum': ['grassland', 'forest', 'desert', 'water', 'volcano', 'ice']},
              'walkable': {'type': 'boolean'}, 'boundary': arr(geo, 3), 'boundaryInterpretation': {'const': 'short_arc_spherical_polygon'}})
link = obj({'fromEntity': identifier, 'fromPort': identifier, 'toEntity': identifier, 'toPort': identifier,
            'tolerancePU': nonnegative})
nav = obj({'profiles': arr(obj({'id': identifier, 'allowedBiomes': arr(string, 1), 'maxSlopeDeg': nonnegative,
                                'radiusPU': nonnegative})),
           'nodes': arr(obj({'id': identifier, 'regionId': identifier, 'location': geo, 'entityId': identifier,
                             'anchorId': identifier}, ['id', 'regionId', 'location'])),
           'edges': arr(obj({'from': identifier, 'to': identifier, 'bidirectional': {'type': 'boolean'},
                             'kind': {'enum': ['walk', 'bridge', 'authored_climb']}, 'enabled': {'type': 'boolean'}}))})
schema = obj({'schemaVersion': {'const': '1.0.0'}, 'id': identifier, 'sampleOnly': {'type': 'boolean'},
              'units': {'const': 'PU_seconds_degrees'},
              'planet': obj({'centerPU': vec3, 'seaRadiusPU': {'type': 'number', 'exclusiveMinimum': 0},
                             'coordinateConvention': {'const': 'right_handed_y_north_z_front'}}),
              'materials': arr(ref('material'), 1), 'assets': arr(ref('asset'), 1), 'regions': arr(ref('region'), 1),
              'entities': arr(ref('entity'), 1), 'connections': arr(link), 'navigation': nav,
              'environment': obj({'clock': obj({'fixedStepSeconds': {'type': 'number', 'exclusiveMinimum': 0},
                                               'randomSeed': {'type': 'integer'}, 'pauseWhenHidden': {'const': True},
                                               'resumePolicy': {'const': 'clamp_no_catchup'}}),
                                   'wind': obj({'space': {'const': 'planet'}, 'direction': vec3,
                                                'speedPUPerSecond': nonnegative, 'gustPeriodSeconds': {'type': 'number', 'exclusiveMinimum': 0}}),
                                   'reducedMotion': {'type': 'boolean'}}),
              'queryContract': obj({'space': {'const': 'planet'}, 'miss': {'const': 'null'},
                                    'fields': {'const': ['regionId', 'entityId', 'positionPU', 'heightPU', 'surfaceNormal', 'radialUp', 'walkable', 'supportType']}})})
schema.update({'$schema': 'http://json-schema.org/draft-07/schema#', '$id': 'https://petsoul.local/schema/planet-runtime-1.0.0.json',
               'title': 'PetSoul planet runtime contract', 'definitions': {'asset': asset, 'entity': entity, 'region': region, 'material': material}})


def material_sample(ident, shader, **extra):
    return {'id': ident, 'shader': shader, 'version': '1.0.0', 'parameters': {'roughness': .85, 'windWeightMax': .5 if shader=='grass_wind' else 0,
            'flowSpeedPUPerSecond': .08 if shader=='water_flow' else 0, 'waveAmplitudePU': .012 if shader=='water_flow' else 0,
            'foamEnabled': shader=='water_flow', 'bubbleAmplitudePU': 0, **extra}}


def asset_sample(ident, category, materialid, anchors=None, ports=None):
    return {'id': ident, 'variantId': ident, 'categoryId': category, 'version': '1.0.0', 'availability': 'planned',
            'uri': f'export/{ident}/{ident}.glb', 'lods': [], 'materialIds': [materialid], 'anchors': anchors or [], 'ports': ports or []}


def loc(lat, lon, height=0):
    return {'latitudeDeg': lat, 'longitudeDeg': lon, 'heightPU': height}


def entity_sample(ident, assetid, location, interaction='none', support='terrain', **extra):
    return {'id': ident, 'assetId': assetid, 'regionId': 'region_sample_grass', 'location': location, 'orientation': 'radial_up',
            'yawDeg': 0, 'uniformScale': 1, 'interaction': {'kind': interaction, 'collider': 'capsule' if interaction=='cat' else 'box' if interaction=='facility' else 'none'},
            'support': {'mode': support}, **extra}


ports_a=[{'id':'inlet','kind':'water','positionPU':[0,0,-.2],'outward':[0,0,-1],'widthPU':.12,'heightPU':0},
         {'id':'outlet','kind':'water','positionPU':[0,0,.2],'outward':[0,0,1],'widthPU':.12,'heightPU':0}]
ports_b=[{'id':'inlet','kind':'water','positionPU':[0,0,-.2],'outward':[0,0,-1],'widthPU':.12,'heightPU':0},
         {'id':'outlet','kind':'water','positionPU':[.15,0,.15],'outward':[1,0,0],'widthPU':.12,'heightPU':0}]
sample={'schemaVersion':'1.0.0','id':'phase0_sample','sampleOnly':True,'units':'PU_seconds_degrees',
        'planet':{'centerPU':[0,0,0],'seaRadiusPU':3,'coordinateConvention':'right_handed_y_north_z_front'},
        'materials':[material_sample('mat_plush','plush_pbr'),material_sample('mat_foliage','grass_wind'),material_sample('mat_water','water_flow')],
        'assets':[asset_sample('grassland_a','01','mat_plush'),asset_sample('broadleaf_a','07','mat_foliage'),
                  asset_sample('river_water_a','16','mat_water',ports=ports_a),asset_sample('river_water_b','16','mat_water',ports=ports_b),
                  asset_sample('cat_a','31','mat_plush'),asset_sample('bridge_a','28','mat_plush',anchors=[
                      {'id':'entry_left','kind':'bridge_end','space':'entity_local','positionPU':[-.2,0,0],'forward':[1,0,0]},
                      {'id':'entry_right','kind':'bridge_end','space':'entity_local','positionPU':[.2,0,0],'forward':[-1,0,0]}])],
        'regions':[{'id':'region_sample_grass','biome':'grassland','walkable':True,'boundary':[loc(0,-10),loc(0,10),loc(25,10),loc(25,-10)],'boundaryInterpretation':'short_arc_spherical_polygon'}],
        'entities':[entity_sample('ground_001','grassland_a',loc(10,0)),
                    entity_sample('tree_001','broadleaf_a',loc(14,-3),instancingGroup='trees_sample'),
                    entity_sample('tree_002','broadleaf_a',loc(14,3),instancingGroup='trees_sample'),
                    entity_sample('water_001','river_water_a',loc(8,0,.01),'water','water'),
                    entity_sample('water_002','river_water_b',loc(15.64,0,.01),'water','water'),
                    entity_sample('cat_001','cat_a',loc(10,2),'cat',business={'petId':'fixture_pet_001'},behavior={'initialState':'idle','navProfileId':'cat_ground'}),
                    entity_sample('bridge_001','bridge_a',loc(11.8,0,.03),'facility')],
        'connections':[{'fromEntity':'water_001','fromPort':'outlet','toEntity':'water_002','toPort':'inlet','tolerancePU':.005}],
        'navigation':{'profiles':[{'id':'cat_ground','allowedBiomes':['grassland','desert','forest'],'maxSlopeDeg':35,'radiusPU':.04}],
                      'nodes':[{'id':'nav_left','regionId':'region_sample_grass','location':loc(11.8,-3),'entityId':'bridge_001','anchorId':'entry_left'},
                               {'id':'nav_right','regionId':'region_sample_grass','location':loc(11.8,3),'entityId':'bridge_001','anchorId':'entry_right'}],
                      'edges':[{'from':'nav_left','to':'nav_right','bidirectional':True,'kind':'bridge','enabled':True}]},
        'environment':{'clock':{'fixedStepSeconds':.05,'randomSeed':20261125,'pauseWhenHidden':True,'resumePolicy':'clamp_no_catchup'},
                       'wind':{'space':'planet','direction':[1,0,0],'speedPUPerSecond':.1,'gustPeriodSeconds':8},'reducedMotion':False},
        'queryContract':{'space':'planet','miss':'null','fields':['regionId','entityId','positionPU','heightPU','surfaceNormal','radialUp','walkable','supportType']}}
for name, value in [('runtime-contract.schema.json',schema),('sample-scene.json',sample)]:
    (ROOT/'spec'/name).write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n')
(ROOT/'spec/runtime-contract.md').write_text('''# P0-08 数据合同说明

版本1.0.0，Draft-07 Schema由仓库已有Ajv6校验，不添加新运行依赖。

sample-scene.json是合同样例，sampleOnly=true，所有GLB availability=planned；不声称这些模型或实际碰撞/导航已经建好。文件引用应在生产包生成时强制检查存在性与哈希。样例包含地形、实例树、两段河道、一只猫、一座设施与业务引用；fixture业务ID不是用户真实数据。

Schema约束字段、单位、类型、经纬范围和枚举；validator另查ID重复、跨表引用、材质/导航/锚点/端口关系、单位向量及正比例。生产模式额外检查资源可用性、哈希、实际几何接缝/禁区/支撑数据。Schema通过不等于几何接缝或路径运行通过。

assetId来自66变体台账；entityId不随加载排序变化；业务petId/deviceId由业务层解析并校验存在性。业务实体被删除时取消交互与任务，转为清晰占位，不静默绑定到别的宠物。设备deviceId由正式设备实体使用；普通桥梁不关联宠物硬件。

资产端口与锚点为entity_local，布局为星球经纬度；相机和点击射线进入星球坐标后查询。水模块端口需要在世界变换后匹配位置、宽度、高度和反向法线；示例连接只表达引用，物理吻合必须通过实际模块对接验收。

统一时钟固定逻辑步0.05秒、渲染插值；后台停止逻辑，恢复时重置时间差且不补跑长时间步。风向为星球空间向量，各位置投影为切向。随机种子固定，不能每次重新载入生成不同布局或动态起点。

合同修改需提升版本、提供迁移和负例检查；不适用元数据允许省略，但引用存在的字段必须有效。设施仅配置需要的动作锚点，不能假定所有物体都可行走或可点击。
''')
print('Wrote strict runtime schema, explicit planned-resource sample and contract explanation.')
