// Three.js r186 - Node System

// global
diagnostic( off, derivative_uniformity );


// structs

struct OutputType {
	@location( 0 ) m0 : vec4<f32>,
	@location( 1 ) m1 : vec4<f32>,
	
};
var<private> output : OutputType;

// uniforms
@binding( 0 ) @group( 1 ) var nodeUniform11_sampler : sampler;
@binding( 1 ) @group( 1 ) var nodeUniform11 : texture_2d<f32>;
@binding( 2 ) @group( 1 ) var nodeUniform12_sampler : sampler;
@binding( 3 ) @group( 1 ) var nodeUniform12 : texture_2d<f32>;
@binding( 5 ) @group( 1 ) var nodeUniform31 : texture_2d<f32>;

struct NodeBuffer_0Struct {
	value : array< vec4<f32>, 4 >
};
@binding( 6 ) @group( 1 )
var<uniform> NodeBuffer_0 : NodeBuffer_0Struct;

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

// vars
var<private> DiffuseColor : vec4<f32>;
var<private> nodeVar42 : vec4<f32>;
var<private> nodeVar43 : vec4<f32>;
var<private> nodeVar44 : vec4<f32>;
var<private> nodeVar45 : vec4<f32>;
var<private> nodeVar46 : vec4<f32>;
var<private> nodeVar47 : vec4<f32>;
var<private> nodeVar48 : vec4<f32>;
var<private> nodeVar49 : vec4<f32>;
var<private> nodeVar50 : f32;
var<private> nodeVar51 : f32;
var<private> nodeVar52 : f32;
var<private> nodeVar53 : bool;
var<private> nodeVar54 : bool;
var<private> nodeVar55 : f32;
var<private> nodeVar56 : f32;
var<private> nodeVar57 : f32;
var<private> nodeVar58 : f32;
var<private> nodeVar59 : f32;
var<private> nodeVar60 : f32;
var<private> nodeVar61 : f32;
var<private> nodeVar62 : f32;
var<private> nodeVar63 : f32;
var<private> nodeVar64 : f32;
var<private> nodeVar65 : f32;
var<private> nodeVar66 : f32;
var<private> nodeVar67 : f32;
var<private> nodeVar68 : f32;
var<private> nodeVar69 : f32;
var<private> nodeVar70 : f32;
var<private> nodeVar71 : f32;
var<private> nodeVar72 : f32;
var<private> nodeVar73 : f32;
var<private> nodeVar74 : f32;
var<private> nodeVar75 : vec3<f32>;
var<private> nodeVar76 : vec3<f32>;
var<private> nodeVar77 : vec3<f32>;
var<private> nodeVar78 : f32;
var<private> nodeVar79 : f32;
var<private> nodeVar80 : vec3<f32>;
var<private> nodeVar81 : f32;
var<private> nodeVar82 : vec3<f32>;
var<private> nodeVar83 : vec3<f32>;
var<private> nodeVar84 : vec3<f32>;
var<private> nodeVar85 : vec3<f32>;
var<private> EmissiveColor : vec3<f32>;
var<private> nodeVar86 : vec4<f32>;
var<private> nodeVar87 : vec4<f32>;
var<private> nodeVar88 : vec4<f32>;
var<private> nodeVar89 : vec4<f32>;
var<private> nodeVar90 : vec3<f32>;
var<private> nodeVar91 : vec4<f32>;
var<private> nodeVar92 : vec4<f32>;
var<private> nodeVar93 : vec4<f32>;
var<private> nodeVar94 : f32;
var<private> nodeVar95 : f32;
var<private> nodeVar96 : vec3<f32>;
var<private> nodeVar97 : f32;
var<private> nodeVar98 : f32;
var<private> normalView : vec3<f32>;
var<private> normalWorld : vec3<f32>;
var<private> nodeVar99 : vec3<f32>;
var<private> nodeVar100 : f32;
var<private> nodeVar101 : vec2<f32>;
var<private> nodeVar102 : vec2<i32>;
var<private> nodeVar103 : vec4<f32>;
var<private> nodeVar104 : vec4<f32>;
var<private> nodeVar105 : f32;
var<private> nodeVar106 : f32;
var<private> nodeVar107 : vec4<f32>;
var<private> nodeVar108 : vec2<f32>;
var<private> nodeVar109 : vec2<f32>;
var<private> nodeVar110 : vec2<f32>;
var<private> nodeVar111 : vec2<f32>;
var<private> Output : vec4<f32>;
var<private> irradiance : vec3<f32>;
var<private> nodeVar112 : f32;
var<private> nodeVar113 : f32;
var<private> nodeVar114 : f32;
var<private> nodeVar115 : vec3<f32>;
var<private> nodeVar116 : vec3<f32>;
var<private> directDiffuse : vec3<f32>;
var<private> nodeVar117 : vec3<f32>;
var<private> nodeVar118 : vec4<f32>;
var<private> nodeVar119 : vec4<f32>;
var<private> nodeVar120 : vec3<f32>;
var<private> nodeVar121 : vec3<f32>;
var<private> nodeVar122 : f32;
var<private> nodeVar123 : vec3<f32>;
var<private> nodeVar124 : vec3<f32>;
var<private> nodeVar125 : vec3<f32>;
var<private> nodeVar126 : vec3<f32>;
var<private> nodeVar127 : vec3<f32>;
var<private> indirectDiffuse : vec3<f32>;
var<private> nodeVar128 : vec4<f32>;
var<private> nodeVar129 : vec4<f32>;
var<private> nodeVar130 : vec4<f32>;
var<private> ambientOcclusion : f32;
var<private> nodeVar131 : vec3<f32>;
var<private> totalDiffuse : vec3<f32>;
var<private> nodeVar132 : vec3<f32>;
var<private> totalSpecular : vec3<f32>;
var<private> directSpecular : vec3<f32>;
var<private> indirectSpecular : vec3<f32>;
var<private> nodeVar133 : vec3<f32>;
var<private> outgoingLight : vec3<f32>;
var<private> nodeVar134 : vec3<f32>;
var<private> nodeVar135 : vec4<f32>;
var<private> modelViewMatrix : mat4x4<f32>;
var<private> nodeVar136 : vec4<f32>;
var<private> nodeVar137 : vec4<f32>;

// codes
fn tsl_mod_float( x : f32, y : f32 ) -> f32 { return x - y * floor( x / y ); }
fn feLampTerm ( wp : vec3<f32>, n : vec3<f32>, lamp : vec2<f32> ) -> f32 {

	var nodeVar0 : vec3<f32>;
	var nodeVar1 : f32;
	var nodeVar2 : f32;

	nodeVar0 = ( vec3<f32>( lamp.x, 5.62, lamp.y ) - wp );
	nodeVar1 = dot( nodeVar0, nodeVar0 );
	nodeVar2 = max( ( 1.0 - ( nodeVar1 / 132.0 ) ), 0.0 );

	return ( ( ( max( ( dot( n, nodeVar0 ) * inverseSqrt( nodeVar1 ) ), 0.0 ) * nodeVar2 ) * nodeVar2 ) * ( 34.0 / ( nodeVar1 + 7.0 ) ) );

}




@fragment
fn main( @location( 0 ) positionLocal : vec3<f32>,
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
	@builtin( position ) fragCoord : vec4<f32> ) -> OutputType {

	// flow
	// code

	nodeVar42 = textureSampleLevel( nodeUniform11, nodeUniform11_sampler, ( ( vHImpC0 + clamp( vHImpUv, vec2<f32>( 0.02 ), vec2<f32>( 0.98 ) ) ) / vec2<f32>( 8.0 ) ), 0.0 );
	nodeVar43 = textureSampleLevel( nodeUniform11, nodeUniform11_sampler, ( ( vHImpC1 + clamp( vHImpUv, vec2<f32>( 0.02 ), vec2<f32>( 0.98 ) ) ) / vec2<f32>( 8.0 ) ), 0.0 );
	nodeVar44 = textureSampleLevel( nodeUniform11, nodeUniform11_sampler, ( ( vHImpC2 + clamp( vHImpUv, vec2<f32>( 0.02 ), vec2<f32>( 0.98 ) ) ) / vec2<f32>( 8.0 ) ), 0.0 );
	nodeVar45 = ( ( ( nodeVar42 * vec4<f32>( vHImpW.x ) ) + ( nodeVar43 * vec4<f32>( vHImpW.y ) ) ) + ( nodeVar44 * vec4<f32>( vHImpW.z ) ) );
	nodeVar46 = textureSampleLevel( nodeUniform12, nodeUniform12_sampler, ( ( vHImpC0 + clamp( vHImpUv, vec2<f32>( 0.02 ), vec2<f32>( 0.98 ) ) ) / vec2<f32>( 8.0 ) ), 0.0 );
	nodeVar47 = textureSampleLevel( nodeUniform12, nodeUniform12_sampler, ( ( vHImpC1 + clamp( vHImpUv, vec2<f32>( 0.02 ), vec2<f32>( 0.98 ) ) ) / vec2<f32>( 8.0 ) ), 0.0 );
	nodeVar48 = textureSampleLevel( nodeUniform12, nodeUniform12_sampler, ( ( vHImpC2 + clamp( vHImpUv, vec2<f32>( 0.02 ), vec2<f32>( 0.98 ) ) ) / vec2<f32>( 8.0 ) ), 0.0 );
	nodeVar49 = ( ( ( nodeVar46 * vec4<f32>( vHImpW.x ) ) + ( nodeVar47 * vec4<f32>( vHImpW.y ) ) ) + ( nodeVar48 * vec4<f32>( vHImpW.z ) ) );
	nodeVar50 = tsl_mod_float( floor( fragCoord.xy.x ), 4.0 );
	nodeVar51 = tsl_mod_float( floor( fragCoord.xy.y ), 4.0 );
	nodeVar53 = ( nodeVar49.w > 0.45 );

	if ( nodeVar53 ) {

		nodeVar52 = mix( 0.95, 0.42, object.nodeUniform13 );

	} else {

		nodeVar52 = 0.42;

	}


	if ( ( vHImpFade >= 0.0 ) ) {


		if ( ( object.nodeUniform14 < 0.5 ) ) {

			nodeVar55 = fract( ( 52.9829189 * fract( dot( fragCoord.xy, vec2<f32>( 0.06711056, 0.00583715 ) ) ) ) );

		} else {

			nodeVar57 = ( tsl_mod_float( nodeVar50, 2.0 ) + ( tsl_mod_float( nodeVar51, 2.0 ) * 2.0 ) );

			if ( ( nodeVar57 < 0.5 ) ) {

				nodeVar56 = 0.0;

			} else {


				if ( ( nodeVar57 < 1.5 ) ) {

					nodeVar58 = 8.0;

				} else {


					if ( ( nodeVar57 < 2.5 ) ) {

						nodeVar59 = 12.0;

					} else {

						nodeVar59 = 4.0;

					}

					nodeVar58 = nodeVar59;

				}

				nodeVar56 = nodeVar58;

			}

			nodeVar61 = ( floor( ( nodeVar50 / 2.0 ) ) + ( floor( ( nodeVar51 / 2.0 ) ) * 2.0 ) );

			if ( ( nodeVar61 < 0.5 ) ) {

				nodeVar60 = 0.0;

			} else {


				if ( ( nodeVar61 < 1.5 ) ) {

					nodeVar62 = 2.0;

				} else {


					if ( ( nodeVar61 < 2.5 ) ) {

						nodeVar63 = 3.0;

					} else {

						nodeVar63 = 1.0;

					}

					nodeVar62 = nodeVar63;

				}

				nodeVar60 = nodeVar62;

			}

			nodeVar55 = ( ( ( nodeVar56 + nodeVar60 ) + 0.5 ) / 16.0 );

		}

		nodeVar54 = ( abs( vHImpFade ) <= nodeVar55 );

	} else {


		if ( ( object.nodeUniform14 < 0.5 ) ) {

			nodeVar64 = fract( ( 52.9829189 * fract( dot( fragCoord.xy, vec2<f32>( 0.06711056, 0.00583715 ) ) ) ) );

		} else {

			nodeVar66 = ( tsl_mod_float( nodeVar50, 2.0 ) + ( tsl_mod_float( nodeVar51, 2.0 ) * 2.0 ) );

			if ( ( nodeVar66 < 0.5 ) ) {

				nodeVar65 = 0.0;

			} else {


				if ( ( nodeVar66 < 1.5 ) ) {

					nodeVar67 = 8.0;

				} else {


					if ( ( nodeVar66 < 2.5 ) ) {

						nodeVar68 = 12.0;

					} else {

						nodeVar68 = 4.0;

					}

					nodeVar67 = nodeVar68;

				}

				nodeVar65 = nodeVar67;

			}

			nodeVar70 = ( floor( ( nodeVar50 / 2.0 ) ) + ( floor( ( nodeVar51 / 2.0 ) ) * 2.0 ) );

			if ( ( nodeVar70 < 0.5 ) ) {

				nodeVar69 = 0.0;

			} else {


				if ( ( nodeVar70 < 1.5 ) ) {

					nodeVar71 = 2.0;

				} else {


					if ( ( nodeVar70 < 2.5 ) ) {

						nodeVar72 = 3.0;

					} else {

						nodeVar72 = 1.0;

					}

					nodeVar71 = nodeVar72;

				}

				nodeVar69 = nodeVar71;

			}

			nodeVar64 = ( ( ( nodeVar65 + nodeVar69 ) + 0.5 ) / 16.0 );

		}

		nodeVar54 = ( abs( vHImpFade ) > nodeVar64 );

	}


	if ( ( ( nodeVar45.w < nodeVar52 ) || nodeVar54 ) ) {

		discard;
		

	}

	nodeVar73 = ( ( nodeVar49.xy.x * 2.0 ) - 1.0 );
	nodeVar74 = ( ( nodeVar49.xy.y * 2.0 ) - 1.0 );
	nodeVar75 = normalize( vec3<f32>( nodeVar73, max( 0.05, ( ( 1.0 - abs( nodeVar73 ) ) - abs( nodeVar74 ) ) ), nodeVar74 ) );

	if ( nodeVar53 ) {

		nodeVar76 = ( mix( ( mix( nodeVar45.xyz, ( vec3<f32>( dot( nodeVar45.xyz, vec3<f32>( 0.3, 0.59, 0.11 ) ) ) * vec3<f32>( 0.92, 0.96, 0.78 ) ), 0.28 ) * object.nodeUniform15 ), ( mix( vec3<f32>( 0.46, 0.24, 0.08 ), vec3<f32>( 0.64, 0.36, 0.11 ), vHImpSeed ) * vec3<f32>( clamp( ( dot( nodeVar45.xyz, vec3<f32>( 0.3, 0.59, 0.11 ) ) * 1.65 ), 0.16, 1.04 ) ) ), object.nodeUniform16 ) * vec3<f32>( mix( 1.0, mix( 0.84, 1.16, vHImpSeed ), object.nodeUniform17 ) ) );

	} else {

		nodeVar76 = ( nodeVar45.xyz * vec3<f32>( 1.24 ) );

	}

	nodeVar77 = nodeVar76;
	nodeVar78 = cos( vHImpRot );
	nodeVar79 = sin( vHImpRot );
	nodeVar80 = normalize( vec3<f32>( ( ( nodeVar75.x * nodeVar78 ) + ( nodeVar75.z * nodeVar79 ) ), nodeVar75.y, ( ( nodeVar75.z * nodeVar78 ) - ( nodeVar75.x * nodeVar79 ) ) ) );

	if ( nodeVar53 ) {

		nodeVar81 = 0.85;

	} else {

		nodeVar81 = 0.55;

	}

	nodeVar77 = mix( nodeVar77, vec3<f32>( 0.88, 0.92, 0.98 ), ( ( smoothstep( 0.32, 0.72, nodeVar80.y ) * object.nodeUniform18 ) * nodeVar81 ) );

	if ( ( ( object.nodeUniform19 > 0.5 ) && ( object.nodeUniform19 < 1.5 ) ) ) {


		if ( ( abs( vHImpFade ) < 0.99 ) ) {

			nodeVar83 = vec3<f32>( 0.12, 0.95, 1.0 );

		} else {

			nodeVar83 = vec3<f32>( 0.95, 0.22, 0.28 );

		}

		nodeVar82 = nodeVar83;

	} else {


		if ( ( ( object.nodeUniform19 > 1.5 ) && ( object.nodeUniform19 < 2.5 ) ) ) {

			nodeVar84 = ( ( nodeVar80 * vec3<f32>( 0.5 ) ) + vec3<f32>( 0.5 ) );

		} else {


			if ( ( object.nodeUniform19 > 2.5 ) ) {

				nodeVar85 = vec3<f32>( nodeVar49.z );

			} else {

				nodeVar85 = nodeVar77;

			}

			nodeVar84 = nodeVar85;

		}

		nodeVar82 = nodeVar84;

	}

	nodeVar77 = nodeVar82;
	DiffuseColor = vec4<f32>( nodeVar77, 1.0 );
	DiffuseColor.w = ( DiffuseColor.w * object.nodeUniform20 );
	DiffuseColor.w = 1.0;
	nodeVar86 = textureSampleLevel( nodeUniform12, nodeUniform12_sampler, ( ( vHImpC0 + clamp( vHImpUv, vec2<f32>( 0.02 ), vec2<f32>( 0.98 ) ) ) / vec2<f32>( 8.0 ) ), 0.0 );
	nodeVar87 = textureSampleLevel( nodeUniform12, nodeUniform12_sampler, ( ( vHImpC1 + clamp( vHImpUv, vec2<f32>( 0.02 ), vec2<f32>( 0.98 ) ) ) / vec2<f32>( 8.0 ) ), 0.0 );
	nodeVar88 = textureSampleLevel( nodeUniform12, nodeUniform12_sampler, ( ( vHImpC2 + clamp( vHImpUv, vec2<f32>( 0.02 ), vec2<f32>( 0.98 ) ) ) / vec2<f32>( 8.0 ) ), 0.0 );
	nodeVar89 = ( ( ( nodeVar86 * vec4<f32>( vHImpW.x ) ) + ( nodeVar87 * vec4<f32>( vHImpW.y ) ) ) + ( nodeVar88 * vec4<f32>( vHImpW.z ) ) );
	nodeVar90 = v_positionWorld;
	nodeVar91 = textureSampleLevel( nodeUniform12, nodeUniform12_sampler, ( ( vHImpC0 + clamp( vHImpUv, vec2<f32>( 0.02 ), vec2<f32>( 0.98 ) ) ) / vec2<f32>( 8.0 ) ), 0.0 );
	nodeVar92 = textureSampleLevel( nodeUniform12, nodeUniform12_sampler, ( ( vHImpC1 + clamp( vHImpUv, vec2<f32>( 0.02 ), vec2<f32>( 0.98 ) ) ) / vec2<f32>( 8.0 ) ), 0.0 );
	nodeVar93 = textureSampleLevel( nodeUniform12, nodeUniform12_sampler, ( ( vHImpC2 + clamp( vHImpUv, vec2<f32>( 0.02 ), vec2<f32>( 0.98 ) ) ) / vec2<f32>( 8.0 ) ), 0.0 );
	nodeVar94 = ( ( ( ( ( nodeVar91 * vec4<f32>( vHImpW.x ) ) + ( nodeVar92 * vec4<f32>( vHImpW.y ) ) ) + ( nodeVar93 * vec4<f32>( vHImpW.z ) ) ).xy.x * 2.0 ) - 1.0 );
	nodeVar95 = ( ( ( ( ( nodeVar91 * vec4<f32>( vHImpW.x ) ) + ( nodeVar92 * vec4<f32>( vHImpW.y ) ) ) + ( nodeVar93 * vec4<f32>( vHImpW.z ) ) ).xy.y * 2.0 ) - 1.0 );
	nodeVar96 = normalize( vec3<f32>( nodeVar94, max( 0.05, ( ( 1.0 - abs( nodeVar94 ) ) - abs( nodeVar95 ) ) ), nodeVar95 ) );
	nodeVar97 = cos( vHImpRot );
	nodeVar98 = sin( vHImpRot );
	normalView = normalize( ( render.cameraViewMatrix * vec4<f32>( normalize( vec3<f32>( ( ( nodeVar96.x * nodeVar97 ) + ( nodeVar96.z * nodeVar98 ) ), nodeVar96.y, ( ( nodeVar96.z * nodeVar97 ) - ( nodeVar96.x * nodeVar98 ) ) ) ), 0.0 ) ).xyz );
	normalWorld = normalize( ( vec4<f32>( normalView, 0.0 ) * render.cameraViewMatrix ).xyz );
	nodeVar99 = normalWorld;
	nodeVar100 = 0.0;

	if ( ( object.nodeUniform29 >= 0.01 ) ) {

		nodeVar101 = floor( ( ( nodeVar90.xz - object.nodeUniform30.xy ) * vec2<f32>( 0.08333333333333333 ) ) );

		if ( ( ( ( ( nodeVar101.x >= 0.0 ) && ( nodeVar101.y >= 0.0 ) ) && ( nodeVar101.x < object.nodeUniform30.z ) ) && ( nodeVar101.y < object.nodeUniform30.w ) ) ) {

			nodeVar102 = vec2<i32>( nodeVar101 );

			for ( var i : i32 = 0; i < 4; i ++ ) {

				nodeVar103 = textureLoad( nodeUniform31, vec2<i32>( ( object.nodeUniform32 * vec3<f32>( vec2<f32>( vec2<i32>( ( ( nodeVar102.x * 4 ) + i ), nodeVar102.y ) ), 1.0 ) ).xy ), u32( 0u ) );
				nodeVar104 = nodeVar103;

				if ( ( nodeVar104.x > 90000.0 ) ) {

					break;
					

				}

				nodeVar105 = 0.0;
				nodeVar106 = 0.0;

				if ( ( f32( object.nodeUniform33 ) > 0.0 ) ) {


					for ( var i : i32 = 0; i < 4; i ++ ) {


						if ( ( ( i * 2 ) >= object.nodeUniform33 ) ) {

							break;
							

						}

						nodeVar107 = NodeBuffer_0.value[ i ];
						nodeVar108 = ( nodeVar104.xy - nodeVar107.xy );
						nodeVar109 = ( nodeVar104.xy - nodeVar107.zw );

						if ( ( ( dot( nodeVar108, nodeVar108 ) < 0.25 ) || ( dot( nodeVar109, nodeVar109 ) < 0.25 ) ) ) {

							nodeVar105 = 1.0;
							

						}

						nodeVar110 = ( nodeVar104.zw - nodeVar107.xy );
						nodeVar111 = ( nodeVar104.zw - nodeVar107.zw );

						if ( ( ( dot( nodeVar110, nodeVar110 ) < 0.25 ) || ( dot( nodeVar111, nodeVar111 ) < 0.25 ) ) ) {

							nodeVar106 = 1.0;
							

						}


					}

					

				}

				nodeVar100 = ( nodeVar100 + ( feLampTerm( nodeVar90, nodeVar99, nodeVar104.xy ) * ( 1.0 - nodeVar105 ) ) );

				if ( ( nodeVar104.z < 90000.0 ) ) {

					nodeVar100 = ( nodeVar100 + ( feLampTerm( nodeVar90, nodeVar99, nodeVar104.zw ) * ( 1.0 - nodeVar106 ) ) );
					

				}


			}

			

		}

		

	}

	EmissiveColor = ( ( ( object.nodeUniform21 * vec3<f32>( object.nodeUniform22 ) ) + clamp( ( ( ( ( ( ( ( mix( vec3<f32>( 0.2, 0.4, 0.08 ), vec3<f32>( 0.58, 0.26, 0.05 ), object.nodeUniform16 ) * object.nodeUniform23 ) * vec3<f32>( pow( max( dot( normalize( ( render.cameraPosition - v_positionWorld ) ), ( - object.nodeUniform26 ) ), 0.0 ), 4.2 ) ) ) * vec3<f32>( nodeVar89.w ) ) * vec3<f32>( ( ( nodeVar89.z * 0.7 ) + 0.3 ) ) ) * vec3<f32>( smoothstep( -0.02, 0.22, object.nodeUniform26.y ) ) ) * vec3<f32>( object.nodeUniform27 ) ) * vec3<f32>( 0.28 ) ), vec3<f32>( 0.0 ), vec3<f32>( 0.26 ) ) ) + ( DiffuseColor.xyz * ( object.nodeUniform35 * vec3<f32>( ( nodeVar100 * object.nodeUniform29 ) ) ) ) );
	irradiance = vec3<f32>( 0.0, 0.0, 0.0 );
	nodeVar112 = dot( normalWorld, normalize( render.nodeUniform38 ) );
	nodeVar113 = ( nodeVar112 * 0.5 );
	nodeVar114 = ( nodeVar113 + 0.5 );
	nodeVar115 = mix( render.nodeUniform36, render.nodeUniform37, nodeVar114 );
	nodeVar116 = ( irradiance + nodeVar115 );
	irradiance = nodeVar116;
	directDiffuse = vec3<f32>( 0.0, 0.0, 0.0 );
	nodeVar117 = ( render.nodeUniform39 - render.nodeUniform40 );
	nodeVar118 = vec4<f32>( nodeVar117, 0.0 );
	nodeVar119 = ( render.cameraViewMatrix * nodeVar118 );
	nodeVar120 = normalize( nodeVar119.xyz );
	nodeVar121 = nodeVar120;
	nodeVar122 = dot( normalView, nodeVar121 );
	nodeVar123 = ( vec3<f32>( clamp( nodeVar122, 0.0, 1.0 ) ) * render.nodeUniform41 );
	nodeVar124 = ( DiffuseColor.xyz * vec3<f32>( 0.3183098861837907 ) );
	nodeVar125 = ( nodeVar123 * nodeVar124 );
	nodeVar126 = ( directDiffuse + nodeVar125 );
	directDiffuse = nodeVar126;
	nodeVar127 = ( irradiance + render.nodeUniform42 );
	irradiance = nodeVar127;
	indirectDiffuse = vec3<f32>( 0.0, 0.0, 0.0 );
	nodeVar128 = ( DiffuseColor * vec4<f32>( 0.3183098861837907 ) );
	nodeVar129 = ( vec4<f32>( irradiance, 1.0 ) * nodeVar128 );
	nodeVar130 = ( vec4<f32>( indirectDiffuse, 1.0 ) + nodeVar129 );
	indirectDiffuse = nodeVar130.xyz;
	ambientOcclusion = 1.0;
	nodeVar131 = ( indirectDiffuse * vec3<f32>( ambientOcclusion ) );
	indirectDiffuse = nodeVar131;
	nodeVar132 = ( directDiffuse + indirectDiffuse );
	totalDiffuse = nodeVar132;
	directSpecular = vec3<f32>( 0.0, 0.0, 0.0 );
	indirectSpecular = vec3<f32>( 0.0, 0.0, 0.0 );
	nodeVar133 = ( directSpecular + indirectSpecular );
	totalSpecular = nodeVar133;
	nodeVar134 = ( totalDiffuse + totalSpecular );
	outgoingLight = nodeVar134;
	Output = max( vec4<f32>( ( outgoingLight + EmissiveColor ), DiffuseColor.w ), vec4<f32>( 0.0 ) );
	nodeVar135 = vec4<f32>( mix( Output.xyz, render.nodeUniform43, smoothstep( render.nodeUniform44, render.nodeUniform45, ( - v_positionView.z ) ) ), Output.w );
	Output = nodeVar135;
	output.m0 = Output;
	modelViewMatrix = ( render.cameraViewMatrix * object.nodeUniform48 );
	nodeVar136 = ( ( render.cameraProjectionMatrix * modelViewMatrix ) * vec4<f32>( positionLocal, 1.0 ) );
	nodeVar137 = ( ( render.nodeUniform49 * ( render.nodeUniform50 * object.nodeUniform51 ) ) * vec4<f32>( positionPrevious, 1.0 ) );
	output.m1 = vec4<f32>( ( ( nodeVar136.xy / vec2<f32>( nodeVar136.w ) ) - ( nodeVar137.xy / vec2<f32>( nodeVar137.w ) ) ), 0.0, 1.0 );

	// result

	return output;

}
