import React from 'react';
import * as futil from './lib/fhirUtil.js';
import * as ftabs from './lib/fhirTables.js';
import * as buckets from './lib/resultsBuckets.js';
import PatientSummarySection from './PatientSummarySection.js';
import styles from './PatientSummary.module.css';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import { useLanguage } from './lib/LanguageContext';
import { useDocumentModal } from './DocumentModalContext';

const RESULTS_LOINC = '30954-2';

export default function PatientSummary({ organized, dcr, title }) {
  
  const { t } = useLanguage();
  const { showDocuments } = useDocumentModal();

  // +------------------------+
  // | renderCollapsibleBlock |
  // +------------------------+

  const renderCollapsibleBlock = (blockKey, blockTitle, content, keyPrefix) => {

    const handleToggle = (e) => {
      const titleEl = e.currentTarget;
      titleEl.classList.toggle(styles.collapsed);
      titleEl.nextElementSibling.classList.toggle(styles.collapsed);
      titleEl.nextElementSibling.nextElementSibling.classList.toggle(styles.collapsed);
    };

    const ret = 
      <React.Fragment key={keyPrefix}>
        <div
          className={styles.blockTitle}
          onClick={handleToggle}
        >
          <span className={styles.blockTitleText}>{blockTitle}</span>
          <span className={styles.collapseIcon}>
            <span className={styles.iconExpand}><ExpandMoreIcon fontSize="small" /></span>
            <span className={styles.iconCollapse}><ExpandLessIcon fontSize="small" /></span>
          </span>
        </div>
        <div className={styles.blockContent}>
          {content}
        </div>
        <div className={styles.blockContentEmpty}></div>
      </React.Fragment>;

	return(ret);
  };

  const renderResourcesTable = (resources) => {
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

  /** One IPS row "Lab, Path & Image Results" with Lab / Pathology / Radiology nested inside. */
  const resultsParentBlock = (section, index) => {
	const resources = [];
	for (const entry of (section.entry || [])) {
	  const ref = entry.reference;
	  const r = organized.byId[ref];
	  if (r && (r.resourceType === 'DiagnosticReport' || r.resourceType === 'Observation')) {
		resources.push(r);
	  }
	}
	const parts = buckets.partitionResults(resources);
	const nested = [
	  { key: 'lab', label: t('resultsLab'), items: parts.lab },
	  { key: 'pathology', label: t('resultsPathology'), items: parts.pathology },
	  { key: 'radiology', label: t('resultsRadiology'), items: parts.radiology },
	].filter((b) => b.items.length > 0);

	const parentTitle = t('ipsSection_30954_2', section.title);

	if (nested.length === 0) {
	  return renderCollapsibleBlock(
		section.title || 'Results',
		parentTitle,
		<PatientSummarySection s={section} organized={organized} dcr={dcr} />,
		`row-section-${index}`
	  );
	}

	return renderCollapsibleBlock(
	  section.title || 'Results',
	  parentTitle,
	  <div className={styles.nestedSections}>
		{nested.map((b) =>
		  renderNestedSubsection(b.label, renderResourcesTable(b.items), `nested-${index}-${b.key}`)
		)}
	  </div>,
	  `row-section-${index}`
	);
  };

  // +-------------+
  // | Main Render |
  // +-------------+
  
  const comp = organized.byType.Composition?.[0] || {};
  const rmap = organized.byId;

  const authors = futil.joinJSXElements((comp.author || []).map((a) => futil.renderGenerator(a, rmap)), ', ');
  const heading = title || comp.title || 'Patient Summary';

  const sectionNodes = [];
  (comp.section || []).forEach((s, index) => {
	const codingCode = s.code && s.code.coding && s.code.coding[0]
	  ? s.code.coding[0].code
	  : "";
	if (codingCode === RESULTS_LOINC) {
	  sectionNodes.push(resultsParentBlock(s, index));
	  return;
	}
	const translationKey = `ipsSection_${codingCode.replaceAll('-', '_')}`;
	sectionNodes.push(
	  renderCollapsibleBlock(
		s.title,
		t(translationKey, s.title),
		<PatientSummarySection s={s} organized={organized} dcr={dcr} />,
		`row-section-${index}`
	  )
	);
  });

  return (
    <div className={styles.container} key="patient-summary">
      <h2>{heading}</h2>
      <div className={styles.dataTable}>
        {renderCollapsibleBlock(
          'Patient',
          t('patient'),
          <span className={styles.patCell}>{futil.renderPerson(comp.subject, rmap)}</span>,
          'row-patient'
        )}

        {sectionNodes}

        {/* Composition narrative intentionally omitted (Kim: unknown "Composition" block) */}

        {authors && renderCollapsibleBlock(
          'SummaryBy',
          t('summaryPreparedBy'),
          authors,
          'row-summaryby'
        )}
      </div>

    </div>
  );
}
