#include <metal_stdlib>
using namespace metal;

struct PlanetVertex {
    float3 position [[attribute(0)]];
    float3 normal [[attribute(1)]];
    float2 uv [[attribute(2)]];
    float4 color [[attribute(3)]];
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
};

struct PlanetVertexOut {
    float4 position [[position]];
    float3 worldPosition;
    float3 normal;
    float2 uv;
    float4 color;
    float3 localPosition;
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
};

vertex PlanetVertexOut planetVertex(
    PlanetVertex in [[stage_in]],
    constant FrameUniforms &frame [[buffer(1)]],
    constant ObjectUniforms &object [[buffer(2)]]
) {
    PlanetVertexOut out;
    float4 worldPosition = object.model * float4(in.position, 1.0);
    out.position = frame.projection * frame.view * worldPosition;
    out.worldPosition = worldPosition.xyz;
    out.normal = normalize((object.model * float4(in.normal, 0.0)).xyz);
    out.uv = in.uv;
    out.color = in.color;
    out.localPosition = in.position;
    return out;
}

vertex float4 planetShadowVertex(
    PlanetVertex in [[stage_in]],
    constant FrameUniforms &frame [[buffer(1)]],
    constant ObjectUniforms &object [[buffer(2)]]
) {
    return frame.shadowViewProjection * object.model * float4(in.position, 1.0);
}

vertex GrassVertexOut grassVertex(
    PlanetVertex in [[stage_in]],
    constant FrameUniforms &frame [[buffer(1)]],
    const device GrassInstance *instances [[buffer(3)]],
    uint instanceID [[instance_id]]
) {
    GrassInstance instance = instances[instanceID];
    float4 worldPosition = instance.transform * float4(in.position, 1.0);
    GrassVertexOut out;
    out.position = frame.projection * frame.view * worldPosition;
    out.worldPosition = worldPosition.xyz;
    out.normal = normalize((instance.transform * float4(in.normal, 0.0)).xyz);
    out.uv = in.uv;
    out.color = instance.color;
    return out;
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

    float diffuseTerm = max(dot(normal, lightDirection), 0.0);
    float hemisphere = saturate(normal.y * 0.5 + 0.5);
    float3 ambient = mix(frame.groundColor.rgb, frame.skyColor.rgb, hemisphere);
    float3 color = baseColor * (frame.sunColor.rgb * diffuseTerm * shadowVisibility + ambient);

    float3 halfVector = normalize(lightDirection + viewDirection);
    float specular = pow(max(dot(normal, halfVector), 0.0), 28.0);
    specular *= (1.0 - material.roughness) * 0.18;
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
    depth2d<float> shadowMap [[texture(2)]],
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

    float bladeTip = smoothstep(0.22, 0.98, in.uv.y);
    float3 baseColor = in.color.rgb;
    baseColor *= mix(float3(0.47, 0.67, 0.34), float3(1.38, 1.29, 0.62), bladeTip);
    float strandX = in.uv.x * 3.0 + 0.29 * in.uv.y * in.uv.y;
    float ridge = 1.0 - smoothstep(0.035, 0.21, abs(fract(strandX) - 0.5));
    baseColor *= 0.92 + 0.22 * ridge;

    float diffuseTerm = max(dot(normal, lightDirection), 0.0);
    float hemisphere = saturate(normal.y * 0.5 + 0.5);
    float3 ambient = mix(frame.groundColor.rgb, frame.skyColor.rgb, hemisphere);
    float3 color = baseColor * (frame.sunColor.rgb * diffuseTerm * shadowVisibility + ambient);
    float backlight = pow(saturate(dot(viewDirection, -lightDirection)), 2.0);
    color += baseColor * frame.sunColor.rgb * backlight * bladeTip * 0.16 * shadowVisibility;

    color = tonemapACES(color);
    color = pow(color, saturate(float3(1.0 / 2.2)));
    return float4(color, 1.0);
}
