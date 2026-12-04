import React from 'react';
import * as futil from './lib/fhirUtil.js';
import * as ftabs from './lib/fhirTables.js';
import * as res from './lib/resources.js';
import * as buckets from './lib/resultsBuckets.js';
import styles from './PatientSummary.module.css';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import { useLanguage } from './lib/LanguageContext';
import { useDocumentModal } from './DocumentModalContext';

/** Resource types fhirTables.js can render (keep in sync with renderConfig there). */
const RENDERABLE_TYPES = new Set([
  'Patient',
  'Practitioner',
  'RelatedPerson',
  'Condition',
  'MedicationStatement',
  'MedicationAdministration',
  'MedicationDispense',
  'MedicationRequest',
  'AllergyIntolerance',
  'Observation',
  'Immunization',
  'Procedure',
  'CarePlan',
  'Consent',
  'DeviceUseStatement',
  'ClinicalImpression',
  'Goal',
  'DocumentReference',
  'DiagnosticReport',
]);

const GROUP_ORDER = [
  'Patient',
  'DiagnosticReport',
  'Observation',
  'MedicationRequest',
  'MedicationDispense',
  'MedicationStatement',
  'MedicationAdministration',
  'Condition',
  'AllergyIntolerance',
  'Procedure',
  'Immunization',
  'DeviceUseStatement',
  'DocumentReference',
  'CarePlan',
  'Goal',
  'Consent',
  'ClinicalImpression',
  'Practitioner',
  'RelatedPerson',
];

/**
 * Unified IPS-style dataTable for lab / ePrescription / eDispensation (and generic Bundle).
 * Groups clinical resources into collapsible blocks inside one bordered grid.
 */
export default function CategoryDocument({ organized, dcr, title }) {
  const { t } = useLanguage();
  const { showDocuments } = useDocumentModal();
  const btype = organized && organized.typeInfo && organized.typeInfo.btype;

  const renderCollapsibleBlock = (blockTitle, content, keyPrefix) => {
    const handleToggle = (e) => {
      const titleEl = e.currentTarget;
      titleEl.classList.toggle(styles.collapsed);
      titleEl.nextElementSibling.classList.toggle(styles.collapsed);
      titleEl.nextElementSibling.nextElementSibling.classList.toggle(styles.collapsed);
    };

    return (
      <React.Fragment key={keyPrefix}>
        <div className={styles.blockTitle} onClick={handleToggle}>
          <span className={styles.blockTitleText}>{blockTitle}</span>
          <span className={styles.collapseIcon}>
            <span className={styles.iconExpand}><ExpandMoreIcon fontSize="small" /></span>
            <span className={styles.iconCollapse}><ExpandLessIcon fontSize="small" /></span>
          </span>
        </div>
        <div className={styles.blockContent}>{content}</div>
        <div className={styles.blockContentEmpty}></div>
      </React.Fragment>
    );
  };

  const renderNestedSubsection = (label, content, key) => {
    const handleToggle = (e) => {
      e.stopPropagation();
      const titleEl = e.currentTarget;
      titleEl.classList.toggle(styles.collapsed);
      titleEl.nextElementSibling.classList.toggle(styles.collapsed);
    };
    return (
      <div key={key} className={styles.nestedSection}>
        <div className={styles.nestedTitle} onClick={handleToggle}>
          <span className={styles.blockTitleText}>{label}</span>
          <span className={styles.collapseIcon}>
            <span className={styles.iconExpand}><ExpandMoreIcon fontSize="small" /></span>
            <span className={styles.iconCollapse}><ExpandLessIcon fontSize="small" /></span>
          </span>
        </div>
        <div className={styles.nestedContent}>{content}</div>
      </div>
    );
  };

  const groupTitle = (rtype) => {
    const map = {
      Patient: t('patient'),
      DiagnosticReport: t('resultsLab'),
      Observation: 'Observations',
      MedicationRequest: 'ePrescription',
      MedicationDispense: t('eDispense'),
      MedicationStatement: 'Medication',
      MedicationAdministration: 'Medication Administrations',
      Condition: 'Problem List',
      AllergyIntolerance: 'Allergies and Intolerances',
      Procedure: 'History of Procedures',
      Immunization: 'Immunizations',
      DeviceUseStatement: t('medicalDevices'),
      DocumentReference: 'Documents',
      CarePlan: 'Care Plans',
      Goal: 'Goals',
      Consent: 'Consents',
      ClinicalImpression: 'Clinical Impressions',
      Practitioner: 'Practitioners',
      RelatedPerson: 'Related Persons',
    };
    return map[rtype] || rtype;
  };

  const renderTypeTable = (resources) => {
    if (!resources || resources.length === 0) return null;
    const tableState = {};
    for (const r of resources) {
      ftabs.addResource(r, tableState, organized);
    }
    return ftabs.renderJSX(tableState, styles.fhirTable, organized, {
      dcr,
      loc: t,
      doc: showDocuments,
    });
  };

  const patients = organized.byType.Patient || [];
  const patientRef = patients[0]
    ? { reference: `Patient/${patients[0].id}` }
    : null;

  const heading =
    title ||
    (organized.typeInfo && organized.typeInfo.label) ||
    'Document';

  const renderPatientBlock = () =>
    patientRef &&
    renderCollapsibleBlock(
      t('patient'),
      <span className={styles.patCell}>
        {futil.renderPerson(patientRef, organized.byId)}
      </span>,
      'row-patient'
    );

  // --- eDispensation: eDispense vs Declined Dispenses ---
  if (btype === res.BTYPE_EDISP) {
    const allDisp = organized.byType.MedicationDispense || [];
    const { dispensed, declined } = buckets.partitionDispenses(allDisp);
    const otherKeys = Object.keys(organized.byType || {})
      .filter((rt) => RENDERABLE_TYPES.has(rt) &&
        rt !== 'Patient' &&
        rt !== 'MedicationDispense' &&
        (organized.byType[rt] || []).length > 0);

    return (
      <div className={styles.container} key={`cat-${btype}`}>
        <h2>{heading}</h2>
        <div className={styles.dataTable}>
          {renderPatientBlock()}
          {dispensed.length > 0 &&
            renderCollapsibleBlock(t('eDispense'), renderTypeTable(dispensed), 'row-edispense')}
          {declined.length > 0 &&
            renderCollapsibleBlock(t('declinedDispenses'), renderTypeTable(declined), 'row-declined')}
          {otherKeys.map((rtype) =>
            renderCollapsibleBlock(
              groupTitle(rtype),
              renderTypeTable(organized.byType[rtype]),
              `row-${rtype}`
            )
          )}
        </div>
      </div>
    );
  }

  // --- Lab category: Lab / Pathology / Radiology ---
  if (btype === res.BTYPE_LAB) {
    const reports = organized.byType.DiagnosticReport || [];
    const observations = organized.byType.Observation || [];
    const resultResources = [...reports, ...observations];
    const parts = buckets.partitionResults(resultResources);

    const otherKeys = Object.keys(organized.byType || {})
      .filter((rt) => RENDERABLE_TYPES.has(rt) &&
        rt !== 'Patient' &&
        rt !== 'DiagnosticReport' &&
        rt !== 'Observation' &&
        (organized.byType[rt] || []).length > 0)
      .sort((a, b) => {
        const ia = GROUP_ORDER.indexOf(a);
        const ib = GROUP_ORDER.indexOf(b);
        return (ia < 0 ? 1000 : ia) - (ib < 0 ? 1000 : ib);
      });

    const nested = [
      { key: 'lab', label: t('resultsLab'), items: parts.lab },
      { key: 'pathology', label: t('resultsPathology'), items: parts.pathology },
      { key: 'radiology', label: t('resultsRadiology'), items: parts.radiology },
    ].filter((b) => b.items.length > 0);

    const resultsParentTitle = t('ipsSection_30954_2', 'Lab, Path & Image Results');

    return (
      <div className={styles.container} key={`cat-${btype}`}>
        <h2>{heading}</h2>
        <div className={styles.dataTable}>
          {renderPatientBlock()}
          {nested.length > 0 &&
            renderCollapsibleBlock(
              resultsParentTitle,
              <div className={styles.nestedSections}>
                {nested.map((b) =>
                  renderNestedSubsection(b.label, renderTypeTable(b.items), `nested-${b.key}`)
                )}
              </div>,
              'row-results-parent'
            )}
          {otherKeys.map((rtype) =>
            renderCollapsibleBlock(
              groupTitle(rtype),
              renderTypeTable(organized.byType[rtype]),
              `row-${rtype}`
            )
          )}
        </div>
      </div>
    );
  }

  // --- Default (eRx / generic Bundle) ---
  const typeKeys = Object.keys(organized.byType || {})
    .filter((rt) => RENDERABLE_TYPES.has(rt) && (organized.byType[rt] || []).length > 0)
    .sort((a, b) => {
      const ia = GROUP_ORDER.indexOf(a);
      const ib = GROUP_ORDER.indexOf(b);
      const sa = ia < 0 ? 1000 : ia;
      const sb = ib < 0 ? 1000 : ib;
      if (sa !== sb) return sa - sb;
      return a.localeCompare(b);
    });

  return (
    <div className={styles.container} key={`cat-${btype || 'bundle'}`}>
      <h2>{heading}</h2>
      <div className={styles.dataTable}>
        {renderPatientBlock()}

        {typeKeys
          .filter((rt) => rt !== 'Patient')
          .map((rtype) =>
            renderCollapsibleBlock(
              groupTitle(rtype),
              renderTypeTable(organized.byType[rtype]),
              `row-${rtype}`
            )
          )}
      </div>
    </div>
  );
}
