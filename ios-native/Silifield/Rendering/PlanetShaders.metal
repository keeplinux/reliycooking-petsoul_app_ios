#include <metal_stdlib>
using namespace metal;

struct PlanetVertex {
    float3 position [[attribute(0)]];
    float3 normal [[attribute(1)]];
    float2 uv [[attribute(2)]];
    float4 color [[attribute(3)]];
    float3 oceanData [[attribute(4)]];
};

struct FrameUniforms {
    float4x4 projection;
    float4x4 view;
    float4x4 shadowViewProjection;
    float4 cameraPosition;
    float4 sunDirection;
    float4 sunColor;
    float4 skyColor;
    float4 groundColor;
    float4 shadowInfo;
    float4 windTime;
};

struct ObjectUniforms {
    float4x4 model;
};

struct MaterialUniforms {
    float4 baseColor;
    float4 emissive;
    float roughness;
    float metallic;
    float textureWeight;
    float sheen;
    float turfWeight;
    float normalScale;
};

struct PlanetVertexOut {
    float4 position [[position]];
    float3 worldPosition;
    float3 normal;
    float2 uv;
    float4 color;
    float3 localPosition;
    float3 oceanData;
};

struct GrassInstance {
    float4x4 transform;
    float4 color;
};

struct GrassVertexOut {
    float4 position [[position]];
    float3 worldPosition;
    float3 normal;
    float2 uv;
    float4 color;
    float3 root;
};

static float2 oceanPhases(float3 direction, float time) {
    float a = dot(direction, float3(0.76, 0.30, -0.57)) * 53.0
        + 2.1 * sin(dot(direction, float3(-0.48, 0.81, 0.33)) * 8.0)
        - time * 0.89;
    float b = dot(direction, float3(-0.35, 0.36, 0.86)) * 86.0
        + 1.4 * sin(dot(direction, float3(0.48, -0.15, 0.86)) * 11.0)
        - time * 1.34;
    return float2(a, b);
}

vertex PlanetVertexOut planetVertex(
    PlanetVertex in [[stage_in]],
    constant FrameUniforms &frame [[buffer(1)]],
    constant ObjectUniforms &object [[buffer(2)]]
) {
    PlanetVertexOut out;
    float3 localPosition = in.position;
    if (in.oceanData.y > 0.0) {
        float3 direction = normalize(in.position);
        float2 phases = oceanPhases(direction, frame.windTime.x);
        float swell = 0.0028 * sin(phases.x) + 0.0016 * sin(phases.y);
        float support = smoothstep(0.031, 0.127, in.oceanData.x)
            * in.oceanData.y * in.oceanData.z;
        localPosition += direction * (support * swell);
    }
    float4 worldPosition = object.model * float4(localPosition, 1.0);
    out.position = frame.projection * frame.view * worldPosition;
    out.worldPosition = worldPosition.xyz;
    out.normal = normalize((object.model * float4(in.normal, 0.0)).xyz);
    out.uv = in.uv;
    out.color = in.color;
    out.localPosition = in.position;
    out.oceanData = in.oceanData;
    return out;
}

vertex float4 planetShadowVertex(
    PlanetVertex in [[stage_in]],
    constant FrameUniforms &frame [[buffer(1)]],
    constant ObjectUniforms &object [[buffer(2)]]
) {
    return frame.shadowViewProjection * object.model * float4(in.position, 1.0);
}

static float3 grassWindOffset(
    GrassInstance instance,
    float2 uv,
    constant FrameUniforms &frame
) {
    float strength = frame.windTime.y;
    if (strength <= 0.0) {
        return float3(0.0);
    }
    float3 root = instance.transform[3].xyz;
    float3 up = normalize(instance.transform[1].xyz);
    float3 wind = float3(0.82, 0.06, 0.47);
    wind -= up * dot(wind, up);
    float windLength = length(wind);
    if (windLength < 0.0001) {
        return float3(0.0);
    }
    wind /= windLength;
    float height = length(instance.transform[1].xyz);
    float tip = pow(saturate(uv.y), 1.55);
    float phase = dot(root, float3(19.0, 7.0, 23.0));
    float time = frame.windTime.x;
    float sway = sin(time * 1.35 + phase) * 0.58
        + sin(time * 2.95 + phase * 1.73) * 0.18
        + sin(time * 0.43 + phase * 0.37) * 0.24;
    float gust = 0.72 + 0.28
        * sin(time * 0.43 + phase * 0.11 + dot(root.xz, float2(0.6, 0.4)));
    float flutter = sin(time * 3.7 + phase * 2.1) * 0.06;
    float3 side = normalize(instance.transform[0].xyz);
    return (wind * sway * gust * 0.28 + side * flutter)
        * (height * tip * strength);
}

vertex GrassVertexOut grassVertex(
    PlanetVertex in [[stage_in]],
    constant FrameUniforms &frame [[buffer(1)]],
    constant ObjectUniforms &object [[buffer(2)]],
    const device GrassInstance *instances [[buffer(3)]],
    uint instanceID [[instance_id]]
) {
    GrassInstance instance = instances[instanceID];
    float4 localPosition = instance.transform * float4(in.position, 1.0);
    localPosition.xyz += grassWindOffset(instance, in.uv, frame);
    float4 worldPosition = object.model * localPosition;
    GrassVertexOut out;
    out.position = frame.projection * frame.view * worldPosition;
    out.worldPosition = worldPosition.xyz;
    out.normal = normalize(
        (object.model * instance.transform * float4(in.normal, 0.0)).xyz
    );
    out.uv = in.uv;
    out.color = instance.color;
    out.root = (object.model * float4(instance.transform[3].xyz, 1.0)).xyz;
    return out;
}

vertex float4 grassShadowVertex(
    PlanetVertex in [[stage_in]],
    constant FrameUniforms &frame [[buffer(1)]],
    constant ObjectUniforms &object [[buffer(2)]],
    const device GrassInstance *instances [[buffer(3)]],
    uint instanceID [[instance_id]]
) {
    GrassInstance instance = instances[instanceID];
    float4 localPosition = instance.transform * float4(in.position, 1.0);
    localPosition.xyz += grassWindOffset(instance, in.uv, frame);
    return frame.shadowViewProjection * object.model * localPosition;
}

static float3 tonemapACES(float3 color) {
    float3 a = color * (2.51 * color + 0.03);
    float3 b = color * (2.43 * color + 0.59) + 0.14;
    return saturate(a / max(b, float3(0.00001)));
}

fragment float4 planetFragment(
    PlanetVertexOut in [[stage_in]],
    constant FrameUniforms &frame [[buffer(0)]],
    constant MaterialUniforms &material [[buffer(1)]],
    texture2d<float> colorTexture [[texture(0)]],
    texture2d<float> turfTexture [[texture(1)]],
    depth2d<float> shadowMap [[texture(2)]],
    texture2d<float> normalMap [[texture(3)]],
    texture2d<float> roughnessMap [[texture(4)]],
    sampler colorSampler [[sampler(0)]],
    sampler shadowSampler [[sampler(1)]]
) {
    float3 normal = normalize(in.normal);
    float3 cameraPosition = frame.cameraPosition.xyz;
    float3 viewDirection = normalize(cameraPosition - in.worldPosition);
    float3 lightDirection = normalize(frame.sunDirection.xyz);
    float shadowVisibility = 1.0;
    if (frame.shadowInfo.z > 0.0) {
        float3 shadowWorldPosition = in.worldPosition + normal * frame.shadowInfo.w;
        float4 shadowPosition = frame.shadowViewProjection * float4(shadowWorldPosition, 1.0);
        float3 shadowCoordinate = shadowPosition.xyz / shadowPosition.w;
        float2 shadowUV = float2(
            shadowCoordinate.x * 0.5 + 0.5,
            0.5 - shadowCoordinate.y * 0.5
        );
        if (all(shadowUV >= 0.0) && all(shadowUV <= 1.0)
            && shadowCoordinate.z >= 0.0 && shadowCoordinate.z <= 1.0) {
            float sum = 0.0;
            for (int y = -1; y <= 1; y++) {
                for (int x = -1; x <= 1; x++) {
                    float2 offset = float2(float(x), float(y)) * frame.shadowInfo.x;
                    float depth = shadowMap.sample(shadowSampler, shadowUV + offset);
                    sum += (shadowCoordinate.z - frame.shadowInfo.y <= depth) ? 1.0 : 0.0;
                }
            }
            shadowVisibility = mix(1.0, sum / 9.0, frame.shadowInfo.z);
        }
    }

    float3 baseColor = in.color.rgb * material.baseColor.rgb;
    if (material.textureWeight > 0.0) {
        baseColor *= colorTexture.sample(colorSampler, in.uv).rgb;
    }
    if (material.turfWeight > 0.0) {
        float grassMask = smoothstep(0.035, 0.085, in.color.g - in.color.r)
            * smoothstep(0.08, 0.22, in.color.g - in.color.b);
        float3 planetPoint = in.localPosition;
        float3 weights = pow(abs(normalize(planetPoint)), float3(6.0));
        weights /= max(weights.x + weights.y + weights.z, 0.00001);
        float3 uvPoint = planetPoint * 2.35;
        float3 turf = turfTexture.sample(colorSampler, uvPoint.zy).rgb * weights.x
            + turfTexture.sample(colorSampler, uvPoint.xz).rgb * weights.y
            + turfTexture.sample(colorSampler, uvPoint.xy).rgb * weights.z;
        baseColor = mix(baseColor, turf * float3(1.08, 1.01, 0.80), grassMask * material.turfWeight);
    }

    bool isOcean = material.turfWeight > 0.5 && in.oceanData.y > 0.0;
    float oceanWet = 0.0;
    float oceanOutlet = 0.0;
    float oceanBroad = 0.0;
    float oceanInterweave = 0.0;
    if (isOcean) {
        float3 direction = normalize(in.localPosition);
        float2 phases = oceanPhases(direction, frame.windTime.x);
        oceanWet = in.oceanData.y;
        oceanOutlet = in.oceanData.z;
        oceanBroad = sin(phases.x) + 0.46 * sin(phases.y);
        float texturePhase = dot(direction, float3(0.30, -0.92, 0.28)) * 121.0
            + phases.y * 0.41;
        oceanInterweave = sin(texturePhase + 1.8 * sin(phases.x));
        float drift = dot(direction, float3(0.45, 0.81, -0.36)) * 37.0;
        float curled = phases.x + 1.2 * sin(phases.y * 0.42) + 1.5 * sin(drift);
        float swellLip = smoothstep(0.74, 0.99, sin(curled));
        float scattered = smoothstep(
            0.11, 0.82,
            0.46 * sin(drift * 1.77 + 1.1 * sin(phases.y))
                + 0.54 * sin(dot(direction, float3(-0.77, 0.15, 0.60)) * 53.0
                    + 1.25 * sin(drift))
        );
        float cap = swellLip * scattered * smoothstep(0.059, 0.16, in.oceanData.x);
        float windbreak = sin(drift * 0.68) + 0.44 * sin(phases.y * 0.39);
        float cycle = fract(frame.windTime.x * 0.21 + 0.34 + 0.18 * windbreak);
        float front = mix(0.108, 0.026, cycle);
        float runup = smoothstep(0.0, 0.22, cycle)
            * (1.0 - smoothstep(0.68, 1.0, cycle));
        float blur = max(0.007, fwidth(in.oceanData.x) * 1.4);
        float ribbon = 1.0 - smoothstep(0.003, blur + 0.009, abs(in.oceanData.x - front));
        float fingers = 0.46 * sin(drift * 2.52 + phases.y * 0.71)
            + 0.54 * sin(texturePhase * 1.13);
        float gaps = smoothstep(-0.30, 0.60, fingers);
        float wash = 1.0 - smoothstep(
            0.002, 0.017, abs(in.oceanData.x - front - 0.023)
        );
        float shallow = smoothstep(0.013, 0.026, in.oceanData.x)
            * (1.0 - smoothstep(0.099, 0.147, in.oceanData.x));
        float foam = (ribbon * gaps + wash * 0.24) * runup * shallow;
        float crest = (cap * 0.195 * oceanOutlet
            + foam * 0.57 * smoothstep(0.40, 0.94, oceanOutlet)) * oceanWet;
        float3 sea = baseColor
            * (1.0 + (0.10 * oceanBroad + 0.028 * oceanInterweave) * oceanWet);
        baseColor = mix(sea, float3(0.81, 0.93, 0.93), crest);
    }

    float roughness = material.roughness;
    if (material.textureWeight > 0.0) {
        float3 sampledNormal = normalMap.sample(colorSampler, in.uv).xyz * 2.0 - 1.0;
        float3 dp1 = dfdx(in.worldPosition);
        float3 dp2 = dfdy(in.worldPosition);
        float2 duv1 = dfdx(in.uv);
        float2 duv2 = dfdy(in.uv);
        float3 dp2perp = cross(dp2, normal);
        float3 dp1perp = cross(normal, dp1);
        float3 tangent = dp2perp * duv1.x + dp1perp * duv2.x;
        float3 bitangent = dp2perp * duv1.y + dp1perp * duv2.y;
        float inverseLength = rsqrt(
            max(max(dot(tangent, tangent), dot(bitangent, bitangent)), 0.000001)
        );
        sampledNormal.xy *= material.normalScale;
        float3x3 tangentFrame = float3x3(
            tangent * inverseLength,
            bitangent * inverseLength,
            normal
        );
        normal = normalize(tangentFrame * sampledNormal);
        roughness = saturate(roughness * roughnessMap.sample(colorSampler, in.uv).r);
    }

    if (isOcean) {
        roughness = mix(roughness, 0.53, oceanWet);
        float waterRelief = (0.0021 * oceanBroad + 0.0004 * oceanInterweave)
            * oceanWet * oceanOutlet;
        float3 seaX = dfdx(in.worldPosition);
        float3 seaY = dfdy(in.worldPosition);
        float3 seaNx = cross(seaY, normal);
        float3 seaNy = cross(normal, seaX);
        float seaBasis = dot(seaX, seaNx);
        float3 seaGradient = sign(seaBasis)
            * (dfdx(waterRelief) * seaNx + dfdy(waterRelief) * seaNy);
        normal = normalize(max(abs(seaBasis), 0.000001) * normal - seaGradient);
    }

    float diffuseTerm = max(dot(normal, lightDirection), 0.0);
    float hemisphere = saturate(normal.y * 0.5 + 0.5);
    float3 ambient = mix(frame.groundColor.rgb, frame.skyColor.rgb, hemisphere);
    float3 color = baseColor * (frame.sunColor.rgb * diffuseTerm * shadowVisibility + ambient);

    float3 halfVector = normalize(lightDirection + viewDirection);
    float specular = pow(max(dot(normal, halfVector), 0.0), 28.0);
    specular *= (1.0 - roughness) * 0.18;
    color += frame.sunColor.rgb * specular * shadowVisibility;

    float rim = pow(1.0 - saturate(dot(normal, viewDirection)), 3.0);
    color += baseColor * rim * material.sheen * 0.12;
    color += material.emissive.rgb;

    color = tonemapACES(color);
    color = pow(color, float3(1.0 / 2.2));
    return float4(color, 1.0);
}

fragment float4 grassFragment(
    GrassVertexOut in [[stage_in]],
    constant FrameUniforms &frame [[buffer(0)]],
    texture2d<float> turfTexture [[texture(1)]],
    depth2d<float> shadowMap [[texture(2)]],
    sampler colorSampler [[sampler(0)]],
    sampler shadowSampler [[sampler(1)]]
) {
    float3 viewDirection = normalize(frame.cameraPosition.xyz - in.worldPosition);
    float3 normal = normalize(in.normal);
    if (dot(normal, viewDirection) < 0.0) {
        normal = -normal;
    }
    float3 lightDirection = normalize(frame.sunDirection.xyz);

    float shadowVisibility = 1.0;
    if (frame.shadowInfo.z > 0.0) {
        // Blades are much thinner than terrain. Use a tighter receiver offset and
        // depth bias so blades can shade neighbouring blades without acne.
        float bladeShadowBias = min(frame.shadowInfo.y, 0.00003);
        float3 shadowWorldPosition = in.worldPosition;
        float4 shadowPosition = frame.shadowViewProjection * float4(shadowWorldPosition, 1.0);
        float3 shadowCoordinate = shadowPosition.xyz / shadowPosition.w;
        float2 shadowUV = float2(
            shadowCoordinate.x * 0.5 + 0.5,
            0.5 - shadowCoordinate.y * 0.5
        );
        if (all(shadowUV >= 0.0) && all(shadowUV <= 1.0)
            && shadowCoordinate.z >= 0.0 && shadowCoordinate.z <= 1.0) {
            float sum = 0.0;
            for (int y = -1; y <= 1; y++) {
                for (int x = -1; x <= 1; x++) {
                    float2 offset = float2(float(x), float(y)) * frame.shadowInfo.x;
                    float depth = shadowMap.sample(shadowSampler, shadowUV + offset);
                    sum += (shadowCoordinate.z - bladeShadowBias <= depth) ? 1.0 : 0.0;
                }
            }
            shadowVisibility = mix(1.0, sum / 9.0, frame.shadowInfo.z);
        }
    }

    float bladeTip = smoothstep(0.22, 0.98, in.uv.y);
    float rootShade = mix(0.64, 1.0, smoothstep(0.0, 0.36, in.uv.y));
    float3 baseColor = in.color.rgb * rootShade;
    baseColor *= mix(float3(0.47, 0.67, 0.34), float3(1.28, 1.26, 0.68), bladeTip);
    float strandX = in.uv.x * 3.0 + 0.29 * in.uv.y * in.uv.y;
    float ridge = 1.0 - smoothstep(0.035, 0.21, abs(fract(strandX) - 0.5));
    baseColor *= 0.92 + 0.22 * ridge;

    float turfLuma = dot(
        turfTexture.sample(colorSampler, in.root.xz * 2.2, level(3.0)).rgb,
        float3(0.2126, 0.7152, 0.0722)
    );
    float patchShade = smoothstep(0.035, 0.28, turfLuma);
    baseColor *= mix(float3(0.94, 0.98, 0.92), float3(1.06, 1.01, 0.82), patchShade);
    float albedoLuma = dot(baseColor, float3(0.2126, 0.7152, 0.0722));
    baseColor = mix(float3(albedoLuma), baseColor, 0.74);

    float diffuseTerm = max(dot(normal, lightDirection), 0.0);
    float hemisphere = saturate(normal.y * 0.5 + 0.5);
    float3 ambient = mix(frame.groundColor.rgb, frame.skyColor.rgb, hemisphere);
    float3 color = baseColor * (frame.sunColor.rgb * diffuseTerm * shadowVisibility + ambient);
    float backlight = pow(saturate(dot(viewDirection, -lightDirection)), 2.0);
    color += baseColor * frame.sunColor.rgb * backlight * bladeTip * 0.20 * shadowVisibility;
    float3 halfVector = normalize(lightDirection + viewDirection);
    float sheen = pow(saturate(dot(normal, halfVector)), 30.0) * bladeTip * 0.10;
    color += frame.sunColor.rgb * sheen * shadowVisibility;

    color = tonemapACES(color);
    color = pow(color, saturate(float3(1.0 / 2.2)));
    return float4(color, 1.0);
}
