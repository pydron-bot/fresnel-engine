// Three.js r186 - Node System

// directives


// structs


// uniforms
@binding( 7 ) @group( 1 ) var nodeUniform1_sampler : sampler;
@binding( 8 ) @group( 1 ) var nodeUniform1 : texture_2d<f32>;

struct renderStruct {
	nodeUniform49 : mat4x4<f32>,
	nodeUniform50 : mat4x4<f32>,
	cameraProjectionMatrix : mat4x4<f32>,
	cameraViewMatrix : mat4x4<f32>,
	cameraPosition : vec3<f32>,
	nodeUniform37 : vec3<f32>,
	nodeUniform38 : vec3<f32>,
	nodeUniform36 : vec3<f32>,
	nodeUniform41 : vec3<f32>,
	nodeUniform42 : vec3<f32>,
	nodeUniform39 : vec3<f32>,
	nodeUniform40 : vec3<f32>,
	nodeUniform43 : vec3<f32>,
	nodeUniform44 : f32,
	nodeUniform45 : f32
};
@binding( 0 ) @group( 0 )
var<uniform> render : renderStruct;

struct objectStruct {
	nodeUniform10 : f32,
	nodeUniform13 : f32,
	nodeUniform14 : f32,
	nodeUniform15 : vec3<f32>,
	nodeUniform16 : f32,
	nodeUniform17 : f32,
	nodeUniform18 : f32,
	nodeUniform19 : f32,
	nodeUniform2 : vec2<f32>,
	nodeUniform20 : f32,
	nodeUniform21 : vec3<f32>,
	nodeUniform22 : f32,
	nodeUniform23 : vec3<f32>,
	nodeUniform25 : mat4x4<f32>,
	nodeUniform26 : vec3<f32>,
	nodeUniform27 : f32,
	nodeUniform29 : f32,
	nodeUniform3 : f32,
	nodeUniform30 : vec4<f32>,
	nodeUniform32 : mat3x3<f32>,
	nodeUniform33 : i32,
	nodeUniform35 : vec3<f32>,
	nodeUniform4 : f32,
	nodeUniform48 : mat4x4<f32>,
	nodeUniform5 : vec4<f32>,
	nodeUniform51 : mat4x4<f32>,
	nodeUniform6 : vec4<f32>,
	nodeUniform7 : vec2<f32>,
	nodeUniform8 : vec4<f32>,
	nodeUniform9 : vec4<f32>
};
@binding( 4 ) @group( 1 )
var<uniform> object : objectStruct;

// varyings

struct VaryingsStruct {
	@location( 0 ) positionLocal : vec3<f32>,
	@location( 1 ) v_positionView : vec3<f32>,
	@location( 2 ) v_positionWorld : vec3<f32>,
	@location( 3 ) positionPrevious : vec3<f32>,
	@location( 4 ) vHImpC0 : vec2<f32>,
	@location( 5 ) vHImpC1 : vec2<f32>,
	@location( 6 ) vHImpC2 : vec2<f32>,
	@location( 7 ) vHImpW : vec3<f32>,
	@location( 8 ) vHImpUv : vec2<f32>,
	@location( 9 ) vHImpRot : f32,
	@location( 10 ) vHImpFade : f32,
	@location( 11 ) vHImpSeed : f32,
	@builtin( position ) builtinClipSpace : vec4<f32>
};
var<private> varyings : VaryingsStruct;

// vars
var<private> nodeVar0 : vec3<f32>;
var<private> nodeVar1 : vec3<f32>;
var<private> nodeVar2 : vec3<f32>;
var<private> nodeVar3 : vec3<f32>;
var<private> nodeVar4 : vec3<f32>;
var<private> nodeVar5 : vec3<f32>;
var<private> nodeVar6 : f32;
var<private> nodeVar7 : f32;
var<private> nodeVar8 : vec3<f32>;
var<private> nodeVar9 : f32;
var<private> nodeVar10 : f32;
var<private> nodeVar11 : f32;
var<private> nodeVar12 : vec2<f32>;
var<private> nodeVar13 : vec2<f32>;
var<private> nodeVar14 : vec2<f32>;
var<private> nodeVar15 : vec2<f32>;
var<private> nodeVar16 : vec2<f32>;
var<private> nodeVar17 : bool;
var<private> nodeVar18 : f32;
var<private> nodeVar19 : f32;
var<private> nodeVar20 : f32;
var<private> nodeVar21 : f32;
var<private> nodeVar22 : vec2<f32>;
var<private> nodeVar23 : vec2<f32>;
var<private> nodeVar24 : vec4<f32>;
var<private> nodeVar25 : vec4<f32>;
var<private> nodeVar26 : vec4<f32>;
var<private> nodeVar27 : vec4<f32>;
var<private> nodeVar28 : f32;
var<private> nodeVar29 : vec2<f32>;
var<private> nodeVar30 : vec2<f32>;
var<private> nodeVar31 : f32;
var<private> nodeVar32 : vec2<f32>;
var<private> nodeVar33 : f32;
var<private> nodeVar34 : f32;
var<private> nodeVar35 : vec2<f32>;
var<private> nodeVar36 : f32;
var<private> nodeVar37 : f32;
var<private> nodeVar38 : vec2<f32>;
var<private> nodeVar39 : f32;
var<private> nodeVar40 : vec3<f32>;
var<private> nodeVar41 : f32;
var<private> modelViewMatrix : mat4x4<f32>;
var<private> VERTEX_nodeVar138 : vec4<f32>;
var<private> v_modelViewProjection : vec4<f32>;
var<private> VERTEX_v_modelViewProjection : vec4<f32>;

// codes


@vertex
fn main( @location( 0 ) position : vec3<f32>,
	@location( 1 ) aImpPose : vec4<f32>,
	@location( 2 ) aImpMeta : vec4<f32>,
	@location( 3 ) uv : vec2<f32> ) -> VaryingsStruct {

	// flow
	// code

	varyings.positionLocal = position;
	nodeVar0 = vec3<f32>( aImpPose.x, ( aImpPose.y + ( 5.9 * aImpMeta.w ) ), aImpPose.z );
	nodeVar1 = ( render.cameraPosition - nodeVar0 );
	nodeVar2 = ( nodeVar1 / vec3<f32>( max( length( nodeVar1 ), 0.001 ) ) );

	if ( ( abs( nodeVar2.y ) > 0.98 ) ) {

		nodeVar3 = vec3<f32>( 1.0, 0.0, 0.0 );

	} else {

		nodeVar3 = vec3<f32>( nodeVar2.z, 0.0, ( - nodeVar2.x ) );

	}

	nodeVar4 = normalize( nodeVar3 );
	nodeVar5 = normalize( cross( nodeVar2, nodeVar4 ) );
	nodeVar6 = cos( aImpMeta.x );
	nodeVar7 = sin( aImpMeta.x );
	nodeVar8 = vec3<f32>( ( ( nodeVar2.x * nodeVar6 ) - ( nodeVar2.z * nodeVar7 ) ), max( nodeVar2.y, 0.0 ), ( ( nodeVar2.x * nodeVar7 ) + ( nodeVar2.z * nodeVar6 ) ) );
	nodeVar9 = max( ( ( abs( nodeVar8.x ) + nodeVar8.y ) + abs( nodeVar8.z ) ), 0.0001 );
	nodeVar10 = ( nodeVar8.x / nodeVar9 );
	nodeVar11 = ( nodeVar8.z / nodeVar9 );
	nodeVar12 = clamp( vec2<f32>( ( ( ( nodeVar10 + nodeVar11 ) * 0.5 ) + 0.5 ), ( ( ( nodeVar10 - nodeVar11 ) * 0.5 ) + 0.5 ) ), vec2<f32>( 0.001 ), vec2<f32>( 0.999 ) );
	nodeVar13 = ( nodeVar12 * vec2<f32>( 7.0 ) );
	nodeVar14 = floor( nodeVar13 );
	nodeVar15 = fract( nodeVar13 );
	varyings.vHImpC0 = nodeVar14;
	nodeVar17 = ( nodeVar15.x > nodeVar15.y );

	if ( nodeVar17 ) {

		nodeVar16 = vec2<f32>( 1.0, 0.0 );

	} else {

		nodeVar16 = vec2<f32>( 0.0, 1.0 );

	}

	varyings.vHImpC1 = ( nodeVar14 + nodeVar16 );
	varyings.vHImpC2 = ( nodeVar14 + vec2<f32>( 1.0, 1.0 ) );

	if ( nodeVar17 ) {

		nodeVar18 = nodeVar15.x;

	} else {

		nodeVar18 = nodeVar15.y;

	}


	if ( nodeVar17 ) {

		nodeVar19 = ( nodeVar15.x - nodeVar15.y );

	} else {

		nodeVar19 = ( nodeVar15.y - nodeVar15.x );

	}


	if ( nodeVar17 ) {

		nodeVar20 = nodeVar15.y;

	} else {

		nodeVar20 = nodeVar15.x;

	}

	varyings.vHImpW = vec3<f32>( ( 1.0 - nodeVar18 ), nodeVar19, nodeVar20 );
	varyings.vHImpUv = vec2<f32>( uv.x, ( 1.0 - uv.y ) );
	varyings.vHImpRot = aImpMeta.x;
	varyings.vHImpFade = aImpMeta.y;
	varyings.vHImpSeed = aImpMeta.z;

	if ( ( abs( aImpMeta.y ) > 0.0001 ) ) {

		nodeVar21 = 1.0;

	} else {

		nodeVar21 = 0.0;

	}

	nodeVar22 = vec2<f32>( aImpPose.x, aImpPose.z );
	nodeVar23 = ( object.nodeUniform2 * vec2<f32>( ( ( object.nodeUniform3 * 0.055 ) * ( ( object.nodeUniform4 * 0.6 ) + 0.4 ) ) ) );
	nodeVar24 = textureSampleLevel( nodeUniform1, nodeUniform1_sampler, ( ( nodeVar22 / vec2<f32>( 58.0 ) ) - nodeVar23 ), 0.0 );
	nodeVar25 = nodeVar24;
	nodeVar26 = textureSampleLevel( nodeUniform1, nodeUniform1_sampler, ( ( ( nodeVar22 / vec2<f32>( 22.0 ) ) - ( nodeVar23 * vec2<f32>( 1.85 ) ) ) + vec2<f32>( 0.31, 0.73 ) ), 0.0 );
	nodeVar27 = nodeVar26;
	nodeVar28 = smoothstep( 0.28, 0.85, ( ( nodeVar25.z * 0.7 ) + ( nodeVar27.z * 0.3 ) ) );
	nodeVar29 = ( ( ( object.nodeUniform2 * vec2<f32>( ( 0.42 + ( nodeVar28 * 0.88 ) ) ) ) + ( ( ( ( nodeVar25.xy * vec2<f32>( 2.0 ) ) - vec2<f32>( 1.0 ) ) * vec2<f32>( 0.55 ) ) + ( ( ( nodeVar27.xy * vec2<f32>( 2.0 ) ) - vec2<f32>( 1.0 ) ) * vec2<f32>( 0.28 ) ) ) ) * vec2<f32>( object.nodeUniform4 ) );
	nodeVar30 = ( nodeVar22 - object.nodeUniform5.xy );
	nodeVar31 = length( nodeVar30 );
	nodeVar29 = ( nodeVar29 + ( ( nodeVar30 / vec2<f32>( max( nodeVar31, 0.0001 ) ) ) * vec2<f32>( ( ( 1.0 - smoothstep( 0.5, max( object.nodeUniform5.z, 0.001 ), nodeVar31 ) ) * object.nodeUniform5.w ) ) ) );
	nodeVar32 = ( nodeVar22 - object.nodeUniform6.xy );
	nodeVar33 = length( nodeVar32 );
	nodeVar34 = ( ( 1.0 - smoothstep( 0.3, max( object.nodeUniform6.z, 0.001 ), nodeVar33 ) ) * object.nodeUniform6.w );
	nodeVar29 = ( nodeVar29 + ( ( ( nodeVar32 / vec2<f32>( max( nodeVar33, 0.0001 ) ) ) * vec2<f32>( ( nodeVar34 * 0.65 ) ) ) + ( object.nodeUniform7 * vec2<f32>( nodeVar34 ) ) ) );
	nodeVar35 = ( nodeVar22 - object.nodeUniform8.xy );
	nodeVar36 = length( nodeVar35 );
	nodeVar37 = ( ( 1.0 - smoothstep( 0.0, 7.0, abs( ( nodeVar36 - object.nodeUniform8.z ) ) ) ) * object.nodeUniform8.w );
	nodeVar29 = ( nodeVar29 + ( ( nodeVar35 / vec2<f32>( max( nodeVar36, 0.0001 ) ) ) * vec2<f32>( nodeVar37 ) ) );
	nodeVar28 = clamp( ( nodeVar28 + ( nodeVar37 * 0.45 ) ), 0.0, 1.0 );
	nodeVar38 = ( nodeVar22 - object.nodeUniform9.xy );
	nodeVar39 = length( nodeVar38 );
	nodeVar29 = ( nodeVar29 + ( ( vec2<f32>( ( - nodeVar38.y ), nodeVar38.x ) / vec2<f32>( max( nodeVar39, 0.0001 ) ) ) * vec2<f32>( ( ( ( smoothstep( 0.4, 2.2, nodeVar39 ) * ( 1.0 - smoothstep( 2.2, max( object.nodeUniform9.z, 0.01 ), nodeVar39 ) ) ) * object.nodeUniform9.w ) * object.nodeUniform4 ) ) ) );
	nodeVar40 = vec3<f32>( nodeVar29.x, nodeVar29.y, nodeVar28 );
	nodeVar41 = smoothstep( 0.0, 1.0, uv.y );
	varyings.positionLocal = ( ( ( nodeVar0 + ( nodeVar4 * vec3<f32>( ( ( position.x * aImpPose.w ) * nodeVar21 ) ) ) ) + ( nodeVar5 * vec3<f32>( ( ( position.y * aImpMeta.w ) * nodeVar21 ) ) ) ) + ( ( ( ( ( vec3<f32>( nodeVar40.x, 0.0, nodeVar40.y ) * vec3<f32>( ( nodeVar41 * nodeVar41 ) ) ) * vec3<f32>( 0.28 ) ) * vec3<f32>( aImpPose.w ) ) * vec3<f32>( object.nodeUniform10 ) ) * nodeVar21 ) );
	varyings.v_positionWorld = ( object.nodeUniform25 * vec4<f32>( varyings.positionLocal, 1.0 ) ).xyz;
	modelViewMatrix = ( render.cameraViewMatrix * object.nodeUniform25 );
	varyings.v_positionView = ( modelViewMatrix * vec4<f32>( varyings.positionLocal, 1.0 ) ).xyz;
	varyings.positionPrevious = position;
	VERTEX_nodeVar138 = ( render.cameraProjectionMatrix * vec4<f32>( varyings.v_positionView, 1.0 ) );
	VERTEX_v_modelViewProjection = VERTEX_nodeVar138;

	// result

	varyings.builtinClipSpace = VERTEX_v_modelViewProjection;

	return varyings;

}
