
//
// Split DiagnosticReport / Observation into Lab / Pathology / Radiology
// (mirrors Android ResultsDocumentMapper.bucketFor).
//

export const BUCKET_LAB = 'lab';
export const BUCKET_PATHOLOGY = 'pathology';
export const BUCKET_RADIOLOGY = 'radiology';

function codeText(Codeable) {
  if (!Codeable) return undefined;
  if (Codeable.text) return Codeable.text;
  const coding = Codeable.coding;
  if (coding && coding.length) {
	return coding[0].display || coding[0].code;
  }
  return undefined;
}

function categoryTokens(resource) {
  const tokens = [];
  const cats = resource.category || [];
  for (const cat of cats) {
	const text = codeText(cat);
	if (text) tokens.push(text);
	for (const coding of (cat.coding || [])) {
	  if (coding.code) tokens.push(coding.code);
	  if (coding.display) tokens.push(coding.display);
	}
  }
  return tokens;
}

/** @returns {'lab'|'pathology'|'radiology'} */
export function bucketFor(resource) {
  if (!resource) return BUCKET_LAB;

  const categoryCodes = categoryTokens(resource);
  const haystack = (categoryCodes.concat([codeText(resource.code) || '']))
	.join(' ')
	.toLowerCase();

  const has = (s) => categoryCodes.some((c) => String(c).toLowerCase() === s.toLowerCase());

  if (has('imaging') || has('18748-4') || has('RAD')) return BUCKET_RADIOLOGY;
  if (has('pathology') || has('18743-5') || has('CP')) return BUCKET_PATHOLOGY;

  if (haystack.includes('patholog') ||
	  haystack.includes('histolog') ||
	  haystack.includes('cytolog') ||
	  haystack.includes('anatomic') ||
	  haystack.includes('biopsy')) {
	return BUCKET_PATHOLOGY;
  }

  if (haystack.includes('radiolog') ||
	  haystack.includes('imaging') ||
	  haystack.includes('x-ray') ||
	  haystack.includes('xray') ||
	  haystack.includes('ultrasound') ||
	  haystack.includes('mri') ||
	  haystack.includes('ct scan') ||
	  haystack.includes('chest x')) {
	return BUCKET_RADIOLOGY;
  }

  return BUCKET_LAB;
}

export function partitionResults(resources) {
  const lab = [];
  const pathology = [];
  const radiology = [];
  for (const r of (resources || [])) {
	switch (bucketFor(r)) {
	  case BUCKET_PATHOLOGY: pathology.push(r); break;
	  case BUCKET_RADIOLOGY: radiology.push(r); break;
	  default: lab.push(r); break;
	}
  }
  return { lab, pathology, radiology };
}

/** Declined / not-dispensed MedicationDispense statuses (Android MpdDocumentMapper). */
export function isDeclinedDispense(resource) {
  const status = (resource && resource.status) ? String(resource.status).toLowerCase() : '';
  return status === 'cancelled' || status === 'declined' || status === 'stopped';
}

export function partitionDispenses(resources) {
  const dispensed = [];
  const declined = [];
  for (const r of (resources || [])) {
	if (isDeclinedDispense(r)) declined.push(r);
	else dispensed.push(r);
  }
  return { dispensed, declined };
}
