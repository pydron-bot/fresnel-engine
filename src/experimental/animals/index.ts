export {
  ANIMAL_SPECIES,
  CAT_PARAMS,
  COW_PARAMS,
  DEER_PARAMS,
  DOG_PARAMS,
  HORSE_PARAMS,
  RETRIEVER_PARAMS,
  SHEPHERD_PARAMS,
  SMALL_DOG_PARAMS,
  blendAnimals,
  estimateAnimalMassKg,
  functionalLegLength,
  type AnimalCoatId,
  type AnimalGait,
  type AnimalParams,
  type AnimalSpeciesId,
} from './params';
export {
  ANIMAL_BONE,
  ANIMAL_BONE_PARENTS,
  buildAnimalMesh,
  buildAnimalRestSkeleton,
  type AnimalFeatureMesh,
  type AnimalRestSkeleton,
  type AnimalSkinMesh,
} from './mesh';
export {
  AnimalWalker,
  animalFroude,
  selectAnimalGait,
  type AnimalPose,
  type FootState,
} from './gait';
export {
  ANIMAL_COAT_PROFILES,
  evaluateAnimalGroom,
  type AnimalCoatProfile,
  type AnimalGroomSample,
} from './coats';
