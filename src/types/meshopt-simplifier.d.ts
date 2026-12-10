// three ships this file without types. Only what service-stage.ts uses is declared.
declare module "three/addons/libs/meshopt_simplifier.module.js" {
  export const MeshoptSimplifier: {
    ready: Promise<void>
    /** Returns the new index and the error reached. `targetError` is a share of the mesh's size. */
    simplify(indices: Uint32Array, positions: Float32Array, stride: number, targetIndexCount: number, targetError: number): [Uint32Array, number]
  }
}
