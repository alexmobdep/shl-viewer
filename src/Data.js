import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Button, TextField, Select, MenuItem } from '@mui/material';
import CircularProgress from '@mui/material/CircularProgress';
import { useOptionalFhir } from './OptionalFhir';
import { verifySHX, SHX_STATUS_NEED_PASSCODE, SHX_STATUS_OK  } from './lib/SHX.js';
import { saveDivToPdfFile, saveDivsToPdfFile, saveDivToFHIR, downloadBundleToJSON } from './lib/saveDiv.js';
import { getDeferringCodeRenderer } from './lib/codes.js';
import * as res from './lib/resources.js';
import ValidationInfo from './ValidationInfo.js';
import WrongPatientWarning from './WrongPatientWarning.js';
import { useLanguage } from './lib/LanguageContext';

import Coverage from './Coverage.js';
import ImmunizationHistory from './ImmunizationHistory.js'
import PatientSummary from './PatientSummary.js';
import CategoryDocument from './CategoryDocument.js';
import Collection from './Collection.js';

/** Preferred category order in the switcher (4 EHDS packs + leftovers). */
const CATEGORY_ORDER = [
  res.BTYPE_PS,
  res.BTYPE_ERX,
  res.BTYPE_EDISP,
  res.BTYPE_LAB,
];

const CATEGORY_LABELS = {
  [res.BTYPE_PS]: 'Patient Summary',
  [res.BTYPE_ERX]: 'ePrescription',
  [res.BTYPE_EDISP]: 'eDispensation',
  [res.BTYPE_LAB]: 'Lab and Pathology Reports',
  [res.BTYPE_COVERAGE]: 'Insurance Coverage',
  [res.BTYPE_IMMUNIZATION]: 'Immunization History',
  [res.BTYPE_BUNDLE]: 'Bundle',
};

function categoryKey(bundle) {
  const info = bundle && bundle.organized && bundle.organized.typeInfo;
  return (info && info.btype) || 'unknown';
}

function categoryLabel(btype, fallback) {
  return CATEGORY_LABELS[btype] || fallback || btype;
}

/** Group flat SHL bundles into one entry per clinical category. */
function groupBundlesByCategory(bundles) {
  const byKey = new Map();
  for (const bundle of bundles) {
	const key = categoryKey(bundle);
	if (!byKey.has(key)) {
	  byKey.set(key, {
		btype: key,
		label: categoryLabel(key, bundleLabel(bundle, key)),
		bundles: [],
	  });
	}
	byKey.get(key).bundles.push(bundle);
  }

  const ordered = [];
  for (const key of CATEGORY_ORDER) {
	if (byKey.has(key)) {
	  ordered.push(byKey.get(key));
	  byKey.delete(key);
	}
  }
  for (const cat of byKey.values()) ordered.push(cat);
  return ordered;
}

function bundleLabel(bundle, fallback = "Shared Information") {
  return (bundle &&
	 bundle.organized &&
	 bundle.organized.typeInfo &&
	 bundle.organized.typeInfo.label) || fallback;
}

/**
 * Merge several organized packs of the same category into one table model
 * (all MedicationRequests / Observations / … in a single CategoryDocument).
 */
function mergeOrganized(bundles, label) {
  const usable = bundles.filter((b) => b.contentOK() && b.organized);
  if (usable.length === 0) return undefined;
  if (usable.length === 1) {
	const only = usable[0].organized;
	return {
	  ...only,
	  typeInfo: {
		...only.typeInfo,
		label: label || only.typeInfo.label,
	  },
	};
  }

  const merged = {
	all: [],
	byId: {},
	byType: {},
	countOfType: function(t) {
	  return(this.byType[t] ? this.byType[t].length : 0);
	},
	countOfTypes: function() {
	  return(Object.keys(this.byType).length);
	},
  };

  const firstInfo = usable[0].organized.typeInfo;
  merged.typeInfo = {
	...firstInfo,
	label: label || categoryLabel(firstInfo.btype, firstInfo.label),
	subjects: firstInfo.subjects || [],
  };

  const seenResource = new Set();
  for (let bi = 0; bi < usable.length; bi++) {
	const organized = usable[bi].organized;
	for (const r of organized.all) {
	  const idKey = r.id ? `${r.resourceType}/${r.id}` : null;
	  // Dedupe Patient (and identical ids) across packs; keep clinical rows even if ids collide.
	  if (idKey && r.resourceType === 'Patient' && seenResource.has(idKey)) continue;
	  if (idKey && r.resourceType === 'Patient') seenResource.add(idKey);

	  merged.all.push(r);
	  const typeKey = r.resourceType;
	  if (!merged.byType[typeKey]) merged.byType[typeKey] = [];
	  merged.byType[typeKey].push(r);

	  if (idKey) {
		if (!merged.byId[idKey]) merged.byId[idKey] = r;
		else if (r.resourceType !== 'Patient') merged.byId[`${idKey}#${bi}`] = r;
	  }
	}
	for (const [k, v] of Object.entries(organized.byId || {})) {
	  if (!merged.byId[k]) merged.byId[k] = v;
	}
  }

  return merged;
}

export default function Data({ shx }) {
  const { t, setBundleLanguage } = useLanguage();

  const [passcode, setPasscode] = useState(undefined);
  const [shxResult, setShxResult] = useState(undefined);
  const [categoryIndex, setCategoryIndex] = useState(0);
  const [showSource, setShowSource] = useState(false);

  const [dcr, setDcr] = useState(getDeferringCodeRenderer());

  const fhir = useOptionalFhir();

  const passcodeRef = useRef(null);

  const categories = useMemo(
	() => (shxResult && shxResult.bundles ? groupBundlesByCategory(shxResult.bundles) : []),
	[shxResult]
  );

  const passcodeClick = async () => {
	setPasscode(passcodeRef.current.value);
	setShxResult(undefined);
  }

  const passcodeKeyDown = (evt) => {
	if (evt.key === 'Enter') passcodeClick();
  }

  const renderNeedPasscode = () => {
  const msg = (passcode && Array.isArray(shxResult.reasons) && shxResult.reasons.length > 0)
            ? shxResult.reasons[0]
            : "This SMART Health Link requires a passcode.";

	return(
	  <>
		<div>{msg}</div>
		<div>
		  <TextField variant='outlined'
					 margin='normal'
					 type='password'
					 autoComplete='off'
					 autoFocus
					 inputRef={passcodeRef}
					 onKeyDown={passcodeKeyDown}
		  />
		</div>
		<div>
		  <Button variant='contained' onClick={ passcodeClick } >
			Submit
		  </Button>
		</div>
	  </>
	);
  }

  const renderError = (reasons) => {
    let displayReasons = Array.isArray(reasons) ? reasons : [reasons];
    displayReasons = displayReasons.map(reason => reason.replaceAll("Error: ", ''));
    return(<div>{displayReasons.join('; ')}</div>);
  }

  const renderOrganizedBody = (organized, title) => {
	if (!organized || !organized.typeInfo) return(undefined);

	switch (organized.typeInfo.btype) {

	  case res.BTYPE_COVERAGE:
		return(<Coverage organized={ organized } dcr={ dcr } />);

	  case res.BTYPE_PS:
		return(<PatientSummary organized={ organized } dcr={ dcr } title={ title || 'Patient Summary' } />);

	  case res.BTYPE_IMMUNIZATION:
		return(<ImmunizationHistory organized={ organized } dcr={ dcr } />);

	  case res.BTYPE_LAB:
	  case res.BTYPE_ERX:
	  case res.BTYPE_EDISP:
	  case res.BTYPE_BUNDLE:
		return(
		  <CategoryDocument
			key={ organized.typeInfo.btype + ':' + (title || organized.typeInfo.label) }
			organized={ organized }
			dcr={ dcr }
			title={ title || organized.typeInfo.label }
		  />
		);

	  default:
		return(<Collection organized={ organized } dcr={ dcr } />);
	}
  }

  const renderCategoryBody = (category) => {
	if (!category || category.bundles.length === 0) return(undefined);

	// IPS / Coverage / Imm: keep per-bundle presenters (Composition-driven).
	// Lab / eRx / eDisp: merge all files into one CategoryDocument table.
	const mergeable = [
	  res.BTYPE_LAB,
	  res.BTYPE_ERX,
	  res.BTYPE_EDISP,
	  res.BTYPE_BUNDLE,
	].includes(category.btype);

	if (mergeable) {
	  const organized = mergeOrganized(category.bundles, category.label);
	  return renderOrganizedBody(organized, category.label);
	}

	if (category.bundles.length === 1) {
	  const b = category.bundles[0];
	  const organized = b.contentOK() ? b.organized : undefined;
	  return renderOrganizedBody(organized, category.label);
	}

	// Multiple IPS (unusual): stack them under the same category.
	return(
	  <>
		{ category.bundles.map((b, i) => {
		  const organized = b.contentOK() ? b.organized : undefined;
		  return(
			<div key={`cat-item-${i}`} style={{ marginBottom: '24px' }}>
			  { renderOrganizedBody(organized, category.label) }
			</div>
		  );
		}) }
	  </>
	);
  }

  const onCategoryChange = (evt) => {
	setCategoryIndex(parseInt(evt.target.value));
  }

  const renderCategoryChooser = () => {
	if (categories.length <= 1) return(undefined);

 	const elts = categories.map((cat, i) => (
	  <MenuItem key={cat.btype} value={i}>
		{cat.label}
	  </MenuItem>
	));

	return(
	  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
		<span style={{ fontWeight: 600 }}>Category:</span>
		<Select
		  value={Math.min(categoryIndex, categories.length - 1)}
		  onChange={ onCategoryChange }
		  size="small"
		>
		  { elts }
		</Select>
	  </div>
	);
  }

  const onSaveCurrentClick = (toFile) => {
	const cat = categories[categoryIndex];
	const baseName = (cat && cat.label) || "Shared Information";
	const div = document.getElementById("bundle-contents");
	if (toFile) {
	  saveDivToPdfFile(div, baseName);
	} else {
	  saveDivToFHIR(fhir, div, baseName);
	}
  }

  const onSaveAllClick = () => {
	const divs = [];
	for (let i = 0; i < categories.length; i++) {
	  const el = document.getElementById(`category-contents-${i}`);
	  if (el) divs.push(el);
	}
	if (divs.length <= 1) {
	  onSaveCurrentClick(true);
	  return;
	}
	saveDivsToPdfFile(divs, "Health Summary");
  }

  const renderDocumentView = () => {
	const multi = categories.length > 1;
	const safeIndex = Math.min(categoryIndex, Math.max(categories.length - 1, 0));
	const category = categories[safeIndex];
	const primaryBundle = category && category.bundles[0];
	const organized = primaryBundle && primaryBundle.contentOK()
	  ? primaryBundle.organized
	  : undefined;
	const elt = renderCategoryBody(category);

	const hiddenSections = multi
	  ? categories.map((cat, i) => (
		  <div
			key={`hidden-category-${i}`}
			id={`category-contents-${i}`}
			aria-hidden="true"
			style={{
			  position: 'absolute',
			  left: '-10000px',
			  top: 0,
			  width: '800px',
			  pointerEvents: 'none',
			}}
		  >
			{ renderCategoryBody(cat) }
		  </div>
		))
	  : null;

	return(
	  <>
		{ renderCategoryChooser() }
		<div id="bundle-contents" key={category ? category.btype : 'doc'}>
		  { primaryBundle && <ValidationInfo bundle={primaryBundle} /> }
		  <WrongPatientWarning organized={organized} />
		  { elt }
		</div>
		<div>
		  { elt && (
			<Button onClick={ () => multi ? onSaveAllClick() : onSaveCurrentClick(true) }>
			  {t('saveToPDF')}
			</Button>
		  )}
		  { elt && !multi && fhir && (
			<Button onClick={ () => onSaveCurrentClick(false) }>save to ehr</Button>
		  )}
		  { elt && primaryBundle && (
			<Button onClick={ () => downloadBundleToJSON(
			  category.bundles.length === 1
				? primaryBundle.fhir
				: { resourceType: 'Bundle', type: 'collection', entry: category.bundles.flatMap((b) => (b.fhir && b.fhir.entry) || []) },
			  "fhir-bundle-data"
			) }>
			  {t('saveToFHIR')}
			</Button>
		  )}
		  <Button onClick={ () => setShowSource(!showSource) }>{t('source')}</Button>
		  { showSource && primaryBundle && (
			<pre><code>{JSON.stringify(
			  category.bundles.length === 1 ? primaryBundle : category.bundles,
			  null,
			  2
			)}</code></pre>
		  )}
		</div>
		{ hiddenSections }
	  </>
	);
  }

  useEffect(() => {
    verifySHX(shx, passcode)
        .then(result => {
            setShxResult(result);
			setCategoryIndex(0);
            if (result && result.shxStatus === SHX_STATUS_OK) {
                console.info("Bundle language detection currently not used");
            }
        })
        .catch(() => {});
  }, [shx, passcode, setBundleLanguage]);

  useEffect(() => {
	let cancelled = false;
	const checkDcr = async () => {
	  if (await dcr.awaitDeferred()) {
		if (!cancelled) setDcr(getDeferringCodeRenderer());
	  }
	}
	checkDcr();
	return () => { cancelled = true; };
  }, [dcr]);

  if (shxResult && shxResult.shxStatus === SHX_STATUS_NEED_PASSCODE) {
	return(renderNeedPasscode());
  }

  if (shxResult && shxResult.shxStatus !== SHX_STATUS_OK) {
	return(renderError(shxResult.reasons));
  }

  if (!shxResult || shxResult.bundles.length === 0) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', width: '100vw' }}>
        <CircularProgress />
      </div>
    );
  }

  return(renderDocumentView());
}
