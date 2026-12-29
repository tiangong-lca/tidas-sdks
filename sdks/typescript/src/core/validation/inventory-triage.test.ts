import assert from 'node:assert/strict';
import test from 'node:test';
import { GlobalReferenceTypeSchema } from '../../schemas/tidas_data_types.schema';
import {
  INVENTORY_TRIAGE_CONTRACT,
  analyzeInventoryTriage,
  analyzeTidasInventoryTriage,
  applyInventoryTriageOperations,
  type InventoryExchangeEvidence,
  type InventoryFlowEvidence,
} from './inventory-triage';

function makeFlow(
  overrides: Partial<InventoryFlowEvidence> = {}
): InventoryFlowEvidence {
  return {
    subject: {
      kind: 'flow',
      id: '11111111-1111-4111-8111-111111111111',
      version: '01.00.000',
    },
    type: 'Product',
    unit: 'kg',
    ...overrides,
  };
}

function makeExchange(
  overrides: Partial<InventoryExchangeEvidence> = {}
): InventoryExchangeEvidence {
  const id = overrides.id ?? '0';
  const flow = overrides.flow ?? makeFlow();
  return {
    id,
    pointer: `/processDataSet/exchanges/exchange/${id}`,
    flow,
    flowReference: {
      '@type': 'flow data set',
      '@refObjectId': flow.subject.id,
      '@version': flow.subject.version,
      '@uri': `../flows/${flow.subject.id}_${flow.subject.version}.xml`,
      'common:shortDescription': [{ '@xml:lang': 'en', '#text': 'Test flow' }],
    },
    direction: 'Output',
    resultingAmount: '1',
    ...overrides,
  };
}

test('analyzeInventoryTriage returns pass for healthy process and isolates caller objects via deep clone', () => {
  const flowRef = {
    '@type': 'flow data set',
    '@refObjectId': '11111111-1111-4111-8111-111111111111',
    '@version': '01.00.000',
    '@uri': '../flows/11111111-1111-4111-8111-111111111111_01.00.000.xml',
    'common:shortDescription': [{ '@xml:lang': 'en', '#text': 'Freight' }],
  };
  const freightFlow = makeFlow({ unit: 'kg*km' });
  const input = {
    subject: {
      kind: 'process' as const,
      id: 'proc-clone',
      version: '01.00.000',
    },
    referenceId: '0',
    authoredBasis: '1 t*km',
    exchanges: [
      makeExchange({
        id: '0',
        flow: freightFlow,
        flowReference: flowRef,
        resultingAmount: '1',
      }),
    ],
  };
  const report = analyzeInventoryTriage(input);
  assert.equal(report.contract, INVENTORY_TRIAGE_CONTRACT);
  assert.equal(report.state, 'deterministic_fix_hint');

  // Mutating caller-owned reference after analysis must NOT mutate emitted operations!
  flowRef['@version'] = '02.00.000';
  const testRefOp = report.findings[0]!.operations.find((op) =>
    op.path.endsWith('/referenceToFlowDataSet')
  );
  assert.ok(testRefOp !== undefined);
  assert.equal(
    (testRefOp.value as Record<string, unknown>)['@version'],
    '01.00.000'
  );
});

test('freight_reference_scale enforces exact decimal 1, complete numeric tokens, and conflict precedence', () => {
  const freightFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '22222222-2222-4222-8222-222222222222',
      version: '01.00.000',
    },
    unit: 'kg*km',
  });

  // 0.1 t*km and -1 t*km must NOT trigger 1000 replacement
  for (const basis of ['0.1 t*km', '-1 t*km', '2.5 t*km']) {
    const res = analyzeInventoryTriage({
      subject: { kind: 'process', id: 'proc-non1', version: '01.00.000' },
      referenceId: '0',
      authoredBasis: basis,
      exchanges: [
        makeExchange({ id: '0', flow: freightFlow, resultingAmount: '1' }),
      ],
    });
    assert.equal(
      res.state,
      'pass',
      `basis="${basis}" should not trigger 1000 hint`
    );
  }

  // Near-one decimal (1.00000000000000001) must NOT round to 1
  const nearOne = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-near1', version: '01.00.000' },
    referenceId: '0',
    authoredBasis: '1 t*km',
    exchanges: [
      makeExchange({
        id: '0',
        flow: freightFlow,
        resultingAmount: '1.00000000000000001',
      }),
    ],
  });
  assert.equal(nearOne.state, 'pass');

  // Conflicting authored unit `1 t*km or per kg*km` -> review_required
  const conflictingUnit = analyzeInventoryTriage({
    subject: {
      kind: 'process',
      id: 'proc-unit-conflict',
      version: '01.00.000',
    },
    referenceId: '0',
    authoredBasis: '1 t*km or per kg*km',
    exchanges: [
      makeExchange({ id: '0', flow: freightFlow, resultingAmount: '1' }),
    ],
  });
  assert.equal(conflictingUnit.state, 'review_required');
  assert.deepEqual(conflictingUnit.findings[0]?.operations, []);

  // Mean 1 vs resulting 2 AND mean 2 vs resulting 1 BOTH escalate to review_required
  for (const [meanAmount, resultingAmount] of [
    ['1', '2'],
    ['2', '1'],
  ] as const) {
    const conflict = analyzeInventoryTriage({
      subject: {
        kind: 'process',
        id: 'proc-amt-conflict',
        version: '01.00.000',
      },
      referenceId: '0',
      authoredBasis: '1 t*km',
      exchanges: [
        makeExchange({
          id: '0',
          flow: freightFlow,
          meanAmount,
          resultingAmount,
        }),
      ],
    });
    assert.equal(conflict.state, 'review_required');
    assert.deepEqual(conflict.findings[0]?.operations, []);
  }
});

test('technosphere_impact_property catches Unicode units and cross-use dimensionalConflict order-independently', () => {
  const numberOfItemsRef = {
    '@type': 'flow property data set',
    '@refObjectId': '01846770-4cfe-4a25-8ad9-919d8d378345',
    '@version': '01.00.000',
    '@uri':
      '../flowproperties/01846770-4cfe-4a25-8ad9-919d8d378345_01.00.000.xml',
    'common:shortDescription': [
      { '@xml:lang': 'en', '#text': 'Number of items' },
    ],
  };
  const makeToxFlow = (dimensionalConflict?: boolean) =>
    makeFlow({
      subject: {
        kind: 'flow',
        id: '33333333-3333-4333-8333-333333333333',
        version: '01.00.000',
      },
      type: 'Product',
      unit: 'Item(s)',
      dimensionalConflict,
      property: {
        name: 'Freshwater ecotoxicity (CTUe)',
        unit: 'CTUe',
        pointer:
          '/flowDataSet/flowProperties/flowProperty/0/referenceToFlowPropertyDataSet',
        value: {
          '@type': 'flow property data set',
          '@refObjectId': '44444444-4444-4444-8444-444444444444',
          '@version': '01.00.000',
        },
      },
    });

  // Unicode superscripts, grams, and [tg_io_uom_tag=m3] must trigger conflict
  for (const comment of [
    '5 m³',
    '5 m²',
    '5 g',
    '2.5 L',
    '[tg_io_uom_tag=m3]',
  ]) {
    const res = analyzeInventoryTriage({
      subject: makeToxFlow().subject,
      flow: makeToxFlow(),
      numberOfItems: numberOfItemsRef,
      otherFlowUses: [
        makeExchange({
          id: '9',
          flow: makeToxFlow(),
          direction: 'Input',
          comment,
        }),
      ],
    });
    assert.equal(
      res.state,
      'review_required',
      `comment="${comment}" must trigger conflict`
    );
  }

  // Order invariance when dimensionalConflict is only on second observation
  const rowClean = makeExchange({ id: '0', flow: makeToxFlow(false) });
  const rowConflict = makeExchange({
    id: '1',
    direction: 'Input',
    flow: makeToxFlow(true),
  });
  const orderA = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'p-a', version: '01.00.000' },
    referenceId: '0',
    numberOfItems: numberOfItemsRef,
    exchanges: [rowClean, rowConflict],
  });
  const orderB = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'p-b', version: '01.00.000' },
    referenceId: '0',
    numberOfItems: numberOfItemsRef,
    exchanges: [rowConflict, rowClean],
  });
  assert.equal(orderA.state, 'review_required');
  assert.equal(orderB.state, 'review_required');
});

test('PM compartment remapping enforces target reservation, uncertainty guard, and aviation exemption', () => {
  const stdAirFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '55555555-5555-4555-8555-555555555555',
      version: '01.00.000',
    },
    type: 'Elementary',
    unit: 'kg',
    compartment: 'standard_air',
    particle: 'PM2.5',
  });
  const stdAirRef = {
    '@type': 'flow data set',
    '@refObjectId': '55555555-5555-4555-8555-555555555555',
    '@version': '01.00.000',
    '@uri': '../flows/55555555-5555-4555-8555-555555555555_01.00.000.xml',
    'common:shortDescription': [
      { '@xml:lang': 'en', '#text': 'Particulates, < 2.5 um' },
    ],
  };
  const upperFlowA = makeFlow({
    subject: {
      kind: 'flow',
      id: '66666666-6666-4666-8666-666666666666',
      version: '01.00.000',
    },
    type: 'Elementary',
    unit: 'kg',
    compartment: 'upper_air',
    particle: 'PM2.5',
  });
  const upperFlowB = makeFlow({
    subject: {
      kind: 'flow',
      id: '77777777-7777-4777-8777-777777777777',
      version: '01.00.000',
    },
    type: 'Elementary',
    unit: 'kg',
    compartment: 'upper_air',
    particle: 'PM2.5',
  });

  // Two upper-air rows contending for the same unused standard-air target -> BOTH review_required
  const contended = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-pm-contend', version: '01.00.000' },
    referenceId: '0',
    activity: 'ground',
    standardAir: [{ flow: stdAirFlow, reference: stdAirRef }],
    exchanges: [
      makeExchange({ id: '0' }),
      makeExchange({
        id: '1',
        direction: 'Output',
        flow: upperFlowA,
        comment: 'Ground-level stack emission',
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        flow: upperFlowB,
        comment: 'Ground-level stack emission',
      }),
    ],
  });
  assert.equal(contended.state, 'review_required');
  assert.equal(contended.findings.length, 2);
  assert.ok(
    contended.findings.every(
      (f) => f.state === 'review_required' && f.operations.length === 0
    )
  );

  // Uncertain comment `Uncertain whether released to air or captured` -> review_required
  const uncertain = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-pm-uncertain', version: '01.00.000' },
    referenceId: '0',
    activity: 'ground',
    standardAir: [{ flow: stdAirFlow, reference: stdAirRef }],
    exchanges: [
      makeExchange({ id: '0' }),
      makeExchange({
        id: '1',
        direction: 'Output',
        flow: upperFlowA,
        comment: 'Uncertain whether released to air or captured',
      }),
    ],
  });
  assert.equal(uncertain.state, 'review_required');
  assert.deepEqual(uncertain.findings[0]?.operations, []);
});

test('land transformation enforces reciprocal one-to-one pairing and bidirectional exemption', () => {
  const fromFlow = makeFlow({
    subject: { kind: 'flow', id: 'f-from', version: '01.00.000' },
    type: 'Elementary',
    unit: 'm2',
    compartment: 'land_transformation',
    land: 'From',
  });
  const toFlowA = makeFlow({
    subject: { kind: 'flow', id: 'f-to-a', version: '01.00.000' },
    type: 'Elementary',
    unit: 'm2',
    compartment: 'land_transformation',
    land: 'To',
    characterizedDirection: 'Output',
  });
  const toFlowB = makeFlow({
    subject: { kind: 'flow', id: 'f-to-b', version: '01.00.000' },
    type: 'Elementary',
    unit: 'm2',
    compartment: 'land_transformation',
    land: 'To',
    characterizedDirection: 'Output',
  });

  // One From matching two distinct To -> BOTH To escalate to review_required (no competing fixes!)
  const oneToMany = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-land-1tomany', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({ id: '0' }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '1',
        flow: fromFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Input',
        resultingAmount: '1',
        flow: toFlowA,
      }),
      makeExchange({
        id: '3',
        direction: 'Input',
        resultingAmount: '1',
        flow: toFlowB,
      }),
    ],
  });
  assert.equal(oneToMany.state, 'review_required');
  assert.equal(oneToMany.findings.length, 2);
  assert.ok(
    oneToMany.findings.every(
      (f) => f.state === 'review_required' && f.operations.length === 0
    )
  );

  // Reciprocal 1-to-1 pair -> deterministic_fix_hint
  const oneToOne = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-land-1to1', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({ id: '0' }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '10',
        flow: fromFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Input',
        resultingAmount: '10.0',
        flow: toFlowA,
      }),
    ],
  });
  assert.equal(oneToOne.state, 'deterministic_fix_hint');
  assert.equal(oneToOne.findings[0]?.rule, 'land_destination_direction');
});

test('applyInventoryTriageOperations requires preimages for every replace and blocks bare replaces', () => {
  const doc = { a: { b: '1' } };
  const bare = applyInventoryTriageOperations(doc, [
    { op: 'replace', path: '/a/b', value: '1000' },
  ]);
  assert.equal(bare.applied, false);
  if (!bare.applied) assert.equal(bare.reason, 'missing_preimage');
  assert.equal(doc.a.b, '1');

  // Ancestor container test guards child replace and rejects unexpected added sibling
  const guarded = applyInventoryTriageOperations(doc, [
    { op: 'test', path: '/a', value: { b: '1' } },
    { op: 'replace', path: '/a/b', value: '1000' },
  ]);
  assert.equal(guarded.applied, true);
  if (guarded.applied) assert.equal(guarded.document.a.b, '1000');

  const drifted = applyInventoryTriageOperations(
    { a: { b: '1', referenceToVariable: 'x' } },
    [
      { op: 'test', path: '/a', value: { b: '1' } },
      { op: 'replace', path: '/a/b', value: '1000' },
    ]
  );
  assert.equal(drifted.applied, false);
  if (!drifted.applied) assert.equal(drifted.reason, 'preimage_mismatch');
});

test('analyzeTidasInventoryTriage enforces schema-valid PM refs, authorizing preimages, array refs, and conflict guards', () => {
  const ugKgId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const fpMassId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const pmUpperId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const pmStdId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const pmIndoorId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const prodFlowId = '99999999-9999-4999-8999-999999999999';

  const ugKg = {
    unitGroupDataSet: {
      unitGroupInformation: {
        dataSetInformation: { 'common:UUID': ugKgId },
        quantitativeReference: { referenceToReferenceUnit: '0' },
      },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
      units: {
        unit: [{ '@dataSetInternalID': '0', name: 'kg', meanValue: '1' }],
      },
    },
  };
  const fpMass = {
    flowPropertyDataSet: {
      flowPropertiesInformation: {
        dataSetInformation: {
          'common:UUID': fpMassId,
          'common:name': [{ '@xml:lang': 'en', '#text': 'Mass' }],
        },
        quantitativeReference: {
          // Schema-valid single-element array GlobalReference
          referenceToReferenceUnitGroup: [
            { '@refObjectId': ugKgId, '@version': '01.00.000' },
          ],
        },
      },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
    },
  };
  const makeTidasFlow = (
    uuid: string,
    baseName: string,
    typeOfDataSet: string,
    category: string
  ) => ({
    flowDataSet: {
      flowInformation: {
        dataSetInformation: {
          'common:UUID': uuid,
          name: {
            baseName: [
              { '@xml:lang': 'en', '#text': baseName },
              { '@xml:lang': 'zh', '#text': `${baseName}（中文）` },
            ],
          },
          classificationInformation: {
            'common:elementaryFlowCategorization': {
              'common:category': [{ '@level': '0', '#text': category }],
            },
          },
        },
        quantitativeReference: { referenceToReferenceFlowProperty: '0' },
      },
      modellingAndValidation: { LCIMethod: { typeOfDataSet } },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
      flowProperties: {
        flowProperty: [
          {
            '@dataSetInternalID': '0',
            meanValue: '1',
            referenceToFlowPropertyDataSet: [
              {
                '@type': 'flow property data set',
                '@refObjectId': fpMassId,
                '@version': '01.00.000',
              },
            ],
          },
        ],
      },
    },
  });

  const prodFlow = makeTidasFlow(
    prodFlowId,
    'Steel plate',
    'Product flow',
    'Metals'
  );
  const pmUpper = makeTidasFlow(
    pmUpperId,
    'Particulates, < 2.5 um',
    'Elementary flow',
    'Emissions to air, lower stratosphere + upper troposphere'
  );
  const pmStd = makeTidasFlow(
    pmStdId,
    'Particulates, < 2.5 um',
    'Elementary flow',
    'Emissions to air, unspecified'
  );
  const pmIndoor = makeTidasFlow(
    pmIndoorId,
    'Particulates, < 2.5 um',
    'Elementary flow',
    'Emissions to air, indoor'
  );

  const proc = {
    processDataSet: {
      processInformation: {
        dataSetInformation: {
          'common:UUID': '12121212-1212-4212-8212-121212121212',
        },
        quantitativeReference: {
          '@type': 'Reference flow(s)',
          referenceToReferenceFlow: ['0'],
        },
      },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
      exchanges: {
        exchange: [
          {
            '@dataSetInternalID': 0, // numeric scalar ID preserved in preimage
            exchangeDirection: 'Output',
            resultingAmount: '1',
            referenceToFlowDataSet: [
              {
                '@type': 'flow data set',
                '@refObjectId': prodFlowId,
                '@version': '01.00.000',
                '@uri': `../flows/${prodFlowId}_01.00.000.xml`,
                'common:shortDescription': [
                  { '@xml:lang': 'en', '#text': 'Steel plate' },
                ],
              },
            ],
          },
          {
            '@dataSetInternalID': '1',
            exchangeDirection: 'Output',
            resultingAmount: '0.001',
            generalComment: [
              { '@xml:lang': 'en', '#text': 'Ground-level stack emission' },
            ],
            referenceToFlowDataSet: {
              '@type': 'flow data set',
              '@refObjectId': pmUpperId,
              '@version': '01.00.000',
              '@uri': `../flows/${pmUpperId}_01.00.000.xml`,
              'common:shortDescription': [
                { '@xml:lang': 'en', '#text': 'Particulates, < 2.5 um' },
              ],
            },
          },
        ],
      },
    },
  };

  // Indoor air candidate must NOT be selected; valid pmStd generates schema-valid GlobalReference!
  const report = analyzeTidasInventoryTriage({
    document: proc,
    activity: 'ground',
    referenceDocuments: [prodFlow, pmUpper, fpMass, ugKg],
    standardAirFlowDocuments: [pmIndoor, pmStd],
  });
  assert.equal(report.state, 'deterministic_fix_hint');
  const pmFinding = report.findings.find(
    (f) => f.rule === 'ground_particulate_compartment'
  )!;
  const applied = applyInventoryTriageOperations(proc, pmFinding.operations);
  assert.equal(applied.applied, true);
  if (applied.applied) {
    const replacedRef =
      applied.document.processDataSet.exchanges.exchange[1]!
        .referenceToFlowDataSet;
    const schemaCheck = GlobalReferenceTypeSchema.safeParse(replacedRef);
    assert.equal(
      schemaCheck.success,
      true,
      `Replaced GlobalReference must satisfy GlobalReferenceTypeSchema: ${JSON.stringify(schemaCheck)}`
    );
    // Preserves bilingual composed description!
    const descs = (replacedRef as Record<string, unknown>)[
      'common:shortDescription'
    ] as Array<{ '@xml:lang': string }>;
    assert.deepEqual(
      descs.map((d) => d['@xml:lang']),
      ['en', 'zh']
    );
  }

  // Stale modification (adding referenceToVariable or changing quantitativeReference) blocks stale ops
  const mutatedProc = structuredClone(proc);
  (
    mutatedProc.processDataSet.exchanges.exchange[1] as Record<string, unknown>
  ).referenceToVariable = 'x';
  const staleCheck = applyInventoryTriageOperations(
    mutatedProc,
    pmFinding.operations
  );
  assert.equal(staleCheck.applied, false);
  if (!staleCheck.applied) assert.equal(staleCheck.reason, 'preimage_mismatch');

  // Duplicate raw exchange ID "0" (second row unresolved) blocks reference-dependent repair
  const dupRawProc = structuredClone(proc);
  (
    dupRawProc.processDataSet.exchanges.exchange as Array<
      Record<string, unknown>
    >
  ).push({
    '@dataSetInternalID': '0',
    exchangeDirection: 'Output',
    resultingAmount: '1',
    referenceToFlowDataSet: {
      '@type': 'flow data set',
      '@refObjectId': '00000000-0000-4000-8000-000000000000',
      '@version': '01.00.000',
      '@uri': '../flows/missing.xml',
      'common:shortDescription': [{ '@xml:lang': 'en', '#text': 'Missing' }],
    },
  });
  const dupReport = analyzeTidasInventoryTriage({
    document: dupRawProc,
    referenceDocuments: [prodFlow, pmUpper, fpMass, ugKg],
  });
  assert.equal(
    dupReport.findings.some(
      (f) => f.rule === 'reference_unresolved' && f.state === 'review_required'
    ),
    true
  );

  // Non-flow quantitativeReference `@type: "Production period"` must NOT trigger freight/reference repair
  const nonFlowQrProc = structuredClone(proc);
  (
    nonFlowQrProc.processDataSet.processInformation
      .quantitativeReference as Record<string, unknown>
  )['@type'] = 'Production period';
  const nonFlowReport = analyzeTidasInventoryTriage({
    document: nonFlowQrProc,
    referenceDocuments: [prodFlow, pmUpper, fpMass, ugKg],
  });
  assert.equal(
    nonFlowReport.findings.some((f) => f.rule === 'reference_unresolved'),
    false
  );

  // Conflicting duplicate Flow reference documents -> review_required (no silent overwrite)
  const conflictingProdFlow = structuredClone(prodFlow);
  conflictingProdFlow.flowDataSet.modellingAndValidation.LCIMethod.typeOfDataSet =
    'Waste flow';
  const conflictDocReport = analyzeTidasInventoryTriage({
    document: proc,
    referenceDocuments: [prodFlow, conflictingProdFlow, pmUpper, fpMass, ugKg],
  });
  assert.equal(conflictDocReport.state, 'review_required');
  assert.equal(
    conflictDocReport.findings.some(
      (f) =>
        f.rule === 'reference_evidence_unresolved' &&
        f.state === 'review_required'
    ),
    true
  );
});

test('unit-aware water closure distinguishes 1000-fold apparent volume closure from unclosed intake and boundary controls', () => {
  const productFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '10101010-1010-4010-8010-101010101010',
      version: '01.00.000',
    },
    type: 'Product',
    unit: 'kg',
    name: 'Aqueous chemical product',
  });
  const freshwaterFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '20202020-2020-4020-8020-202020202020',
      version: '01.00.000',
    },
    type: 'Elementary',
    unit: 'm3',
    name: 'Water, river',
    liquid: 'freshwater',
  });
  const effluentFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '30303030-3030-4030-8030-303030303030',
      version: '01.00.000',
    },
    type: 'Waste',
    unit: 'kg',
    name: 'Wastewater, average',
    liquid: 'effluent',
  });
  const seawaterFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '40404040-4040-4040-8040-404040404040',
      version: '01.00.000',
    },
    type: 'Elementary',
    unit: 'm3',
    name: 'Water, salt, ocean',
    liquid: 'seawater',
  });

  const fullWaterContextPreimages = [
    {
      op: 'test' as const,
      path: '/processDataSet/processInformation/dataSetInformation/common:UUID',
      value: 'proc-water-scale',
    },
    {
      op: 'test' as const,
      path: '/processDataSet/administrativeInformation/publicationAndOwnership/common:dataSetVersion',
      value: '01.00.000',
    },
    {
      op: 'test' as const,
      path: '/processDataSet/processInformation/quantitativeReference',
      value: { '@type': 'Reference flow(s)', referenceToReferenceFlow: '0' },
    },
  ];
  const fullWaterCollectionPreimages = [
    {
      op: 'test' as const,
      path: '/processDataSet/exchanges/exchange',
      value: [{ '@dataSetInternalID': '0' }],
    },
  ];

  // 1. Exact 1000-fold apparent volume error with complete authorizing preimages
  const scaleReport = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-water-scale', version: '01.00.000' },
    referenceId: '0',
    contextPreimages: fullWaterContextPreimages,
    waterClosurePreimages: fullWaterCollectionPreimages,
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        meanAmount: '1.5',
        resultingAmount: '1.5',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '0.5',
        flow: effluentFlow,
      }),
    ],
  });
  assert.equal(scaleReport.state, 'deterministic_fix_hint');
  assert.equal(scaleReport.findings.length, 1);
  assert.equal(scaleReport.findings[0]!.rule, 'water_intake_scale');
  assert.equal(
    scaleReport.findings[0]!.evidence.structured?.density_kg_per_m3,
    1000
  );
  assert.equal(
    scaleReport.findings[0]!.evidence.structured?.proposed_freshwater_m3,
    '0.0015'
  );
  const replaceOps = scaleReport.findings[0]!.operations.filter(
    (op) => op.op === 'replace'
  );
  assert.equal(replaceOps.length, 2);
  assert.deepEqual(
    replaceOps.map((op) => op.value),
    ['0.0015', '0.0015']
  );

  // 1b. Normalized API WITHOUT complete closure preimages downgrades to review_required with zero ops
  const unprotectedNormalized = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-water-nopre', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '1.5',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '0.5',
        flow: effluentFlow,
      }),
    ],
  });
  assert.equal(unprotectedNormalized.state, 'review_required');
  assert.equal(unprotectedNormalized.findings[0]!.rule, 'water_intake_scale');
  assert.deepEqual(unprotectedNormalized.findings[0]!.operations, []);

  // 2. Duplicate exchange ID blocks safe repair -> review_required with zero ops
  const dupIdScale = analyzeInventoryTriage({
    subject: {
      kind: 'process',
      id: 'proc-water-dup-id',
      version: '01.00.000',
    },
    referenceId: '0',
    duplicateExchangeIds: ['1'],
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '1.5',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '0.5',
        flow: effluentFlow,
      }),
    ],
  });
  assert.equal(dupIdScale.state, 'review_required');
  assert.equal(dupIdScale.findings[0]!.rule, 'water_intake_scale');
  assert.deepEqual(dupIdScale.findings[0]!.operations, []);

  // 3. Unclosed high freshwater intake without effluent or boundary exemption -> water_intake_unclosed
  const unclosed = analyzeInventoryTriage({
    subject: {
      kind: 'process',
      id: 'proc-water-unclosed',
      version: '01.00.000',
    },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '5',
        flow: freshwaterFlow,
      }),
    ],
  });
  assert.equal(unclosed.state, 'review_required');
  assert.equal(unclosed.findings[0]!.rule, 'water_intake_unclosed');
  assert.deepEqual(unclosed.findings[0]!.operations, []);

  // 4. Invalid / variable-bound / negative water amounts cannot pass unverified
  const varBound = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-water-var', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '0.5',
        referenceToVariable: 'water_param',
        flow: freshwaterFlow,
      }),
    ],
  });
  assert.equal(varBound.state, 'review_required');
  assert.equal(varBound.findings[0]!.rule, 'water_intake_unclosed');

  // 5. Recognized boundary controls (seawater, biological_growth, brine, concentration, refining, high_purity, high_energy) -> pass
  for (const boundary of [
    'seawater',
    'biological_growth',
    'brine',
    'concentration',
    'refining',
    'high_purity',
    'high_energy',
  ] as const) {
    const control = analyzeInventoryTriage({
      subject: {
        kind: 'process',
        id: `proc-boundary-${boundary}`,
        version: '01.00.000',
      },
      referenceId: '0',
      boundary,
      exchanges: [
        makeExchange({
          id: '0',
          direction: 'Output',
          resultingAmount: '1',
          flow: productFlow,
        }),
        makeExchange({
          id: '1',
          direction: 'Input',
          resultingAmount: '2500',
          flow: freshwaterFlow,
        }),
      ],
    });
    assert.equal(
      control.state,
      'pass',
      `boundary="${boundary}" must not raise false water alarm`
    );
  }

  // 6. Seawater input automatically triggers seawater boundary exemption
  const seawaterDirect = analyzeInventoryTriage({
    subject: {
      kind: 'process',
      id: 'proc-seawater-direct',
      version: '01.00.000',
    },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '2500',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Input',
        resultingAmount: '50',
        flow: seawaterFlow,
      }),
    ],
  });
  assert.equal(seawaterDirect.state, 'pass');
});

test('analyzeTidasInventoryTriage infers liquid water flows, applies boundary controls, and guards unresolved exchanges', () => {
  const ugKgId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0001';
  const ugM3Id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0002';
  const fpMassId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001';
  const fpVolId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0002';
  const prodId = 'cccccccc-cccc-4ccc-8ccc-cccccccc0001';
  const waterId = 'cccccccc-cccc-4ccc-8ccc-cccccccc0002';
  const wasteId = 'cccccccc-cccc-4ccc-8ccc-cccccccc0003';
  const oceanId = 'cccccccc-cccc-4ccc-8ccc-cccccccc0004';
  const steamId = 'cccccccc-cccc-4ccc-8ccc-cccccccc0005';

  const makeUg = (id: string, unit: string) => ({
    unitGroupDataSet: {
      unitGroupInformation: {
        dataSetInformation: { 'common:UUID': id },
        quantitativeReference: { referenceToReferenceUnit: '0' },
      },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
      units: {
        unit: [{ '@dataSetInternalID': '0', name: unit, meanValue: '1' }],
      },
    },
  });
  const makeFp = (id: string, name: string, ugId: string) => ({
    flowPropertyDataSet: {
      flowPropertiesInformation: {
        dataSetInformation: {
          'common:UUID': id,
          'common:name': [{ '@xml:lang': 'en', '#text': name }],
        },
        quantitativeReference: {
          referenceToReferenceUnitGroup: {
            '@refObjectId': ugId,
            '@version': '01.00.000',
          },
        },
      },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
    },
  });
  const makeTidasFlow = (
    id: string,
    name: string,
    typeOfDataSet: string,
    fpId: string
  ) => ({
    flowDataSet: {
      flowInformation: {
        dataSetInformation: {
          'common:UUID': id,
          name: { baseName: [{ '@xml:lang': 'en', '#text': name }] },
        },
        quantitativeReference: { referenceToReferenceFlowProperty: '0' },
      },
      modellingAndValidation: { LCIMethod: { typeOfDataSet } },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
      flowProperties: {
        flowProperty: [
          {
            '@dataSetInternalID': '0',
            meanValue: '1',
            referenceToFlowPropertyDataSet: {
              '@type': 'flow property data set',
              '@refObjectId': fpId,
              '@version': '01.00.000',
            },
          },
        ],
      },
    },
  });

  const refs = [
    makeUg(ugKgId, 'kg'),
    makeUg(ugM3Id, 'm3'),
    makeFp(fpMassId, 'Mass', ugKgId),
    makeFp(fpVolId, 'Volume', ugM3Id),
    makeTidasFlow(prodId, 'Aqueous chemical product', 'Product flow', fpMassId),
    makeTidasFlow(waterId, 'Water, river', 'Elementary flow', fpVolId),
    makeTidasFlow(wasteId, 'Wastewater, average', 'Waste flow', fpMassId),
    makeTidasFlow(oceanId, 'Water, salt, ocean', 'Elementary flow', fpVolId),
    makeTidasFlow(steamId, 'Steam', 'Product flow', fpVolId),
  ];

  const proc = {
    processDataSet: {
      processInformation: {
        dataSetInformation: {
          'common:UUID': '90909090-9090-4090-8090-909090909090',
        },
        quantitativeReference: {
          '@type': 'Reference flow(s)',
          referenceToReferenceFlow: '0',
        },
      },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
      exchanges: {
        exchange: [
          {
            '@dataSetInternalID': '0',
            exchangeDirection: 'Output',
            resultingAmount: '1',
            referenceToFlowDataSet: {
              '@type': 'flow data set',
              '@refObjectId': prodId,
              '@version': '01.00.000',
            },
          },
          {
            '@dataSetInternalID': '1',
            exchangeDirection: 'Input',
            resultingAmount: '1.5',
            referenceToFlowDataSet: {
              '@type': 'flow data set',
              '@refObjectId': waterId,
              '@version': '01.00.000',
            },
          },
          {
            '@dataSetInternalID': '2',
            exchangeDirection: 'Output',
            resultingAmount: '0.5',
            referenceToFlowDataSet: {
              '@type': 'flow data set',
              '@refObjectId': wasteId,
              '@version': '01.00.000',
            },
          },
        ],
      },
    },
  };

  // Raw TIDAS JSON detects water_intake_scale and applies 1.5 -> 0.0015 cleanly
  const report = analyzeTidasInventoryTriage({
    document: proc,
    referenceDocuments: refs,
  });
  assert.equal(report.state, 'deterministic_fix_hint');
  const waterFinding = report.findings.find(
    (f) => f.rule === 'water_intake_scale'
  );
  assert.ok(waterFinding);
  const applied = applyInventoryTriageOperations(proc, waterFinding.operations);
  assert.equal(applied.applied, true);
  if (applied.applied) {
    assert.equal(
      applied.document.processDataSet.exchanges.exchange[1]!.resultingAmount,
      '0.0015'
    );
  }

  // Missing reference document blocks unsafe water_intake_scale deterministic_fix_hint
  const withMissingRef = structuredClone(proc);
  withMissingRef.processDataSet.exchanges.exchange.push({
    '@dataSetInternalID': '3',
    exchangeDirection: 'Output',
    resultingAmount: '5',
    referenceToFlowDataSet: {
      '@type': 'flow data set',
      '@refObjectId': 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      '@version': '01.00.000',
    },
  });
  const missingReport = analyzeTidasInventoryTriage({
    document: withMissingRef,
    referenceDocuments: refs,
  });
  assert.equal(
    missingReport.findings.some((f) => f.rule === 'water_intake_scale'),
    false
  );

  // Independent test: "Water, salt, ocean" classifies as seawater (not freshwater)
  const oceanOnly = structuredClone(proc);
  oceanOnly.processDataSet.exchanges.exchange = [
    oceanOnly.processDataSet.exchanges.exchange[0]!,
    {
      '@dataSetInternalID': '1',
      exchangeDirection: 'Input',
      resultingAmount: '2500',
      referenceToFlowDataSet: {
        '@type': 'flow data set',
        '@refObjectId': oceanId,
        '@version': '01.00.000',
      },
    },
  ];
  assert.equal(
    analyzeTidasInventoryTriage({
      document: oceanOnly,
      referenceDocuments: refs,
    }).state,
    'pass'
  );

  // Independent test: "Steam" (without seawater masking) is excluded from freshwater
  const steamOnly = structuredClone(proc);
  steamOnly.processDataSet.exchanges.exchange = [
    steamOnly.processDataSet.exchanges.exchange[0]!,
    {
      '@dataSetInternalID': '1',
      exchangeDirection: 'Input',
      resultingAmount: '2500',
      referenceToFlowDataSet: {
        '@type': 'flow data set',
        '@refObjectId': steamId,
        '@version': '01.00.000',
      },
    },
  ];
  assert.equal(
    analyzeTidasInventoryTriage({
      document: steamOnly,
      referenceDocuments: refs,
    }).state,
    'pass'
  );

  // Explicit options.boundary exempts unclosed freshwater in raw TIDAS JSON
  const unclosedProc = structuredClone(proc);
  unclosedProc.processDataSet.exchanges.exchange =
    unclosedProc.processDataSet.exchanges.exchange.slice(0, 2);
  const boundaryExempt = analyzeTidasInventoryTriage({
    document: unclosedProc,
    referenceDocuments: refs,
    boundary: 'high_purity',
  });
  assert.equal(boundaryExempt.state, 'pass');

  // Complete closure preimage protects against appended outputs and mutated zero-valued outputs
  const appendedProc = structuredClone(proc);
  appendedProc.processDataSet.exchanges.exchange.push({
    '@dataSetInternalID': '9',
    exchangeDirection: 'Output',
    resultingAmount: '1',
    referenceToFlowDataSet: {
      '@type': 'flow data set',
      '@refObjectId': prodId,
      '@version': '01.00.000',
    },
  });
  const staleAppend = applyInventoryTriageOperations(
    appendedProc,
    waterFinding.operations
  );
  assert.equal(staleAppend.applied, false);
  if (!staleAppend.applied) {
    assert.equal(staleAppend.reason, 'preimage_mismatch');
  }

  // Removing process UUID downgrades raw water_intake_scale to review_required
  const noUuidProc = structuredClone(proc);
  delete (
    noUuidProc.processDataSet.processInformation.dataSetInformation as Record<
      string,
      unknown
    >
  )['common:UUID'];
  const noUuidReport = analyzeTidasInventoryTriage({
    document: noUuidProc,
    referenceDocuments: refs,
  });
  assert.equal(noUuidReport.state, 'review_required');
  assert.equal(noUuidReport.findings[0]!.rule, 'water_intake_scale');
  assert.deepEqual(noUuidReport.findings[0]!.operations, []);

  // Missing FlowProperty document on an exchange blocks deterministic water repair
  const refsMissingFp = refs.filter(
    (doc) =>
      (doc as Record<string, Record<string, unknown>>).flowPropertyDataSet ===
        undefined ||
      ((
        doc as Record<
          string,
          Record<string, Record<string, Record<string, unknown>>>
        >
      ).flowPropertyDataSet?.flowPropertiesInformation?.dataSetInformation?.[
        'common:UUID'
      ] as string | undefined) !== fpVolId
  );
  const missingFpReport = analyzeTidasInventoryTriage({
    document: proc,
    referenceDocuments: refsMissingFp,
  });
  assert.equal(
    missingFpReport.findings.some(
      (f) =>
        f.rule === 'water_intake_scale' && f.state === 'deterministic_fix_hint'
    ),
    false
  );

  // Malformed raw meanAmount: false and referenceToVariable: ['param'] block deterministic repair
  const malformedMeanProc = structuredClone(proc);
  (
    malformedMeanProc.processDataSet.exchanges.exchange[1] as Record<
      string,
      unknown
    >
  ).meanAmount = false;
  const malformedMeanReport = analyzeTidasInventoryTriage({
    document: malformedMeanProc,
    referenceDocuments: refs,
  });
  assert.equal(malformedMeanReport.state, 'review_required');
  assert.equal(
    malformedMeanReport.findings.some(
      (f) => f.rule === 'water_intake_unclosed'
    ),
    true
  );

  const malformedVarProc = structuredClone(proc);
  (
    malformedVarProc.processDataSet.exchanges.exchange[1] as Record<
      string,
      unknown
    >
  ).referenceToVariable = ['param'];
  const malformedVarReport = analyzeTidasInventoryTriage({
    document: malformedVarProc,
    referenceDocuments: refs,
  });
  assert.equal(malformedVarReport.state, 'review_required');
  assert.equal(
    malformedVarReport.findings.some((f) => f.rule === 'water_intake_unclosed'),
    true
  );

  // Non-liquid / service / saline / flowProperties=vapour flows must NOT trigger freshwater scale
  const makeFlowWithProps = (
    id: string,
    baseName: string,
    flowPropertiesText?: string
  ) => ({
    flowDataSet: {
      flowInformation: {
        dataSetInformation: {
          'common:UUID': id,
          name: {
            baseName: [{ '@xml:lang': 'en', '#text': baseName }],
            ...(flowPropertiesText
              ? {
                  flowProperties: [
                    { '@xml:lang': 'en', '#text': flowPropertiesText },
                  ],
                }
              : {}),
          },
        },
        quantitativeReference: { referenceToReferenceFlowProperty: '0' },
      },
      modellingAndValidation: {
        LCIMethod: { typeOfDataSet: 'Elementary flow' },
      },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
      flowProperties: {
        flowProperty: [
          {
            '@dataSetInternalID': '0',
            meanValue: '1',
            referenceToFlowPropertyDataSet: {
              '@type': 'flow property data set',
              '@refObjectId': fpVolId,
              '@version': '01.00.000',
            },
          },
        ],
      },
    },
  });

  const nonFreshwaterCases: Array<[string, string, string | undefined]> = [
    ['cccccccc-cccc-4ccc-8ccc-cccccccc0010', 'Water, gaseous', undefined],
    ['cccccccc-cccc-4ccc-8ccc-cccccccc0011', 'Water, frozen', undefined],
    [
      'cccccccc-cccc-4ccc-8ccc-cccccccc0012',
      'Water treatment service',
      undefined,
    ],
    ['cccccccc-cccc-4ccc-8ccc-cccccccc0013', 'Water, salt', undefined],
    ['cccccccc-cccc-4ccc-8ccc-cccccccc0014', 'Water', 'vapour'],
    ['cccccccc-cccc-4ccc-8ccc-cccccccc0015', 'Water, salt, sole', undefined],
  ];
  for (const [id, baseName, fpText] of nonFreshwaterCases) {
    const testProc = structuredClone(proc);
    testProc.processDataSet.exchanges.exchange[1]!.referenceToFlowDataSet[
      '@refObjectId'
    ] = id;
    const res = analyzeTidasInventoryTriage({
      document: testProc,
      referenceDocuments: [...refs, makeFlowWithProps(id, baseName, fpText)],
    });
    assert.equal(
      res.findings.some((f) => f.rule === 'water_intake_scale'),
      false,
      `"${baseName}" (${fpText ?? ''}) must not trigger freshwater scaling`
    );
  }

  // Positive freshwater names (Freshwater, Groundwater) ARE recognized and trigger water_intake_scale
  for (const [id, baseName] of [
    ['cccccccc-cccc-4ccc-8ccc-cccccccc0020', 'Freshwater'],
    ['cccccccc-cccc-4ccc-8ccc-cccccccc0021', 'Groundwater'],
  ] as const) {
    const testProc = structuredClone(proc);
    testProc.processDataSet.exchanges.exchange[1]!.referenceToFlowDataSet[
      '@refObjectId'
    ] = id;
    const res = analyzeTidasInventoryTriage({
      document: testProc,
      referenceDocuments: [...refs, makeFlowWithProps(id, baseName)],
    });
    assert.equal(
      res.state,
      'deterministic_fix_hint',
      `"${baseName}" must be recognized as liquid freshwater`
    );
    assert.equal(res.findings[0]!.rule, 'water_intake_scale');
  }
});

test('water closure enforces exact decimal preservation, complete isolation, outlet closure math, boundary text, invalid guards, and generic UOM tags', () => {
  const productFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '11111111-1111-4111-8111-111111110001',
      version: '01.00.000',
    },
    type: 'Product',
    unit: 'kg',
    name: 'Aqueous product',
  });
  const freshwaterFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '11111111-1111-4111-8111-111111110002',
      version: '01.00.000',
    },
    type: 'Elementary',
    unit: 'm3',
    name: 'Water, river',
    liquid: 'freshwater',
  });
  const effluentFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '11111111-1111-4111-8111-111111110003',
      version: '01.00.000',
    },
    type: 'Waste',
    unit: 'kg',
    name: 'Wastewater',
    liquid: 'effluent',
  });
  const effluentMjFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '11111111-1111-4111-8111-111111110004',
      version: '01.00.000',
    },
    type: 'Waste',
    unit: 'MJ',
    name: 'Wastewater',
    liquid: 'effluent',
  });
  const naclFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '11111111-1111-4111-8111-111111110005',
      version: '01.00.000',
    },
    type: 'Product',
    unit: 'kg',
    name: 'Sodium chloride',
  });
  const elecFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '11111111-1111-4111-8111-111111110006',
      version: '01.00.000',
    },
    type: 'Product',
    unit: 'kWh',
    name: 'Electricity',
  });
  const seawaterFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '11111111-1111-4111-8111-111111110007',
      version: '01.00.000',
    },
    type: 'Elementary',
    unit: 'm3',
    name: 'Water, salt, ocean',
    liquid: 'seawater',
  });

  // 1. Numeric precision loss (1.5000000000000004 number vs string) -> review_required (no conflicting writes!)
  const roundingConflict = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-round', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        meanAmount: 1.5000000000000004,
        resultingAmount: '1.5000000000000004',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '0.5000000000000004',
        flow: effluentFlow,
      }),
    ],
  });
  assert.equal(roundingConflict.state, 'review_required');
  assert.equal(roundingConflict.findings[0]!.rule, 'water_intake_scale');
  assert.deepEqual(roundingConflict.findings[0]!.operations, []);

  // 2. Unsafe integer numeric amount -> review_required
  const unsafeInt = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-unsafe-int', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: 9007199254740992,
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '9007199254740991',
        flow: effluentFlow,
      }),
    ],
  });
  assert.equal(unsafeInt.state, 'review_required');
  assert.equal(unsafeInt.findings[0]!.rule, 'water_intake_unclosed');
  assert.deepEqual(unsafeInt.findings[0]!.operations, []);

  // 3. Near-closure mismatch (1.50000000001 vs 1.5) -> review_required (requires exact equality for deterministic fix)
  const nearClosure = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-near-close', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '1.50000000001',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '0.5',
        flow: effluentFlow,
      }),
    ],
  });
  assert.equal(nearClosure.state, 'review_required');
  assert.equal(nearClosure.findings[0]!.rule, 'water_intake_scale');
  assert.deepEqual(nearClosure.findings[0]!.operations, []);

  // 4. Additional 1 kg material input blocks water_intake_scale; ancillary kWh input allows it
  const withNaCl = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-nacl', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '1.5',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '0.5',
        flow: effluentFlow,
      }),
      makeExchange({
        id: '3',
        direction: 'Input',
        resultingAmount: '1',
        flow: naclFlow,
      }),
    ],
  });
  assert.equal(
    withNaCl.findings.some((f) => f.rule === 'water_intake_scale'),
    false
  );

  const withElec = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-elec', version: '01.00.000' },
    referenceId: '0',
    contextPreimages: [
      {
        op: 'test',
        path: '/processDataSet/processInformation/dataSetInformation/common:UUID',
        value: 'proc-elec',
      },
      {
        op: 'test',
        path: '/processDataSet/administrativeInformation/publicationAndOwnership/common:dataSetVersion',
        value: '01.00.000',
      },
      {
        op: 'test',
        path: '/processDataSet/processInformation/quantitativeReference',
        value: { '@type': 'Reference flow(s)', referenceToReferenceFlow: '0' },
      },
    ],
    waterClosurePreimages: [
      {
        op: 'test',
        path: '/processDataSet/exchanges/exchange',
        value: [],
      },
    ],
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '1.5',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '0.5',
        flow: effluentFlow,
      }),
      makeExchange({
        id: '3',
        direction: 'Input',
        resultingAmount: '0.2',
        flow: elecFlow,
      }),
    ],
  });
  assert.equal(withElec.state, 'deterministic_fix_hint');
  assert.equal(withElec.findings[0]!.rule, 'water_intake_scale');

  // Duplicate IDs outside the selected triplet STILL block deterministic repair
  const dupOutsideTriplet = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-dup-out', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '1.5',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '0.5',
        flow: effluentFlow,
      }),
      makeExchange({
        id: '9',
        direction: 'Input',
        resultingAmount: '0.1',
        flow: elecFlow,
      }),
      makeExchange({
        id: '9',
        direction: 'Input',
        resultingAmount: '0.2',
        flow: elecFlow,
      }),
    ],
  });
  assert.equal(dupOutsideTriplet.state, 'review_required');
  assert.equal(dupOutsideTriplet.findings[0]!.rule, 'water_intake_scale');
  assert.deepEqual(dupOutsideTriplet.findings[0]!.operations, []);

  // 5. Quantitative outlet closure: tiny effluent (0.5 kg) & incompatible unit (0.5 MJ) fail; 4999 kg closes
  const tinyEffluent = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-tiny-eff', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '5',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '0.5',
        flow: effluentFlow,
      }),
    ],
  });
  assert.equal(tinyEffluent.state, 'review_required');
  assert.equal(tinyEffluent.findings[0]!.rule, 'water_intake_unclosed');

  const mjEffluent = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-mj-eff', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '5',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '0.5',
        flow: effluentMjFlow,
      }),
    ],
  });
  assert.equal(mjEffluent.state, 'review_required');
  assert.equal(mjEffluent.findings[0]!.rule, 'water_intake_unclosed');

  const closedEffluent = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-closed-eff', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '5',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '4999',
        flow: effluentFlow,
      }),
    ],
  });
  assert.equal(closedEffluent.state, 'pass');

  // 6. Conflicting reference product amount triggers water_intake_unclosed instead of silent pass
  const badRefAmount = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-bad-ref', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        meanAmount: '1',
        resultingAmount: '2',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '1.5',
        flow: freshwaterFlow,
      }),
    ],
  });
  assert.equal(badRefAmount.state, 'review_required');
  assert.equal(badRefAmount.findings[0]!.rule, 'water_intake_unclosed');

  // 7. Inferred boundary process names (desalination, fermentation, cultivation, concentration, refining)
  for (const basis of [
    'Seawater desalination plant',
    'Yeast fermentation process',
    'Algae cultivation pond',
    'Ore concentration stage',
    'Crude oil refining unit',
  ]) {
    const inferred = analyzeInventoryTriage({
      subject: {
        kind: 'process',
        id: 'proc-inf-boundary',
        version: '01.00.000',
      },
      referenceId: '0',
      authoredBasis: basis,
      exchanges: [
        makeExchange({
          id: '0',
          direction: 'Output',
          resultingAmount: '1',
          flow: productFlow,
        }),
        makeExchange({
          id: '1',
          direction: 'Input',
          resultingAmount: '2500',
          flow: freshwaterFlow,
        }),
      ],
    });
    assert.equal(inferred.state, 'pass', `basis="${basis}" must be exempt`);
  }

  // 8. Negative quantities NEVER disappear under boundary exemptions or seawater inputs
  const negUnderBoundary = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-neg-bound', version: '01.00.000' },
    referenceId: '0',
    boundary: 'refining',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '-5',
        flow: freshwaterFlow,
      }),
    ],
  });
  assert.equal(negUnderBoundary.state, 'review_required');
  assert.equal(negUnderBoundary.findings[0]!.rule, 'water_intake_unclosed');

  const negSeawater = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-neg-sea', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '1.5',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '0.5',
        flow: effluentFlow,
      }),
      makeExchange({
        id: '3',
        direction: 'Input',
        resultingAmount: '-2',
        flow: seawaterFlow,
      }),
    ],
  });
  assert.equal(negSeawater.state, 'review_required');
  assert.equal(negSeawater.findings[0]!.rule, 'water_intake_unclosed');

  // 9. Generic [tg_io_uom_tag=...] guard: non-count tags block Number-of-items replacement; valid count tags pass
  const numberOfItemsRef = {
    '@type': 'flow property data set',
    '@refObjectId': '01846770-4cfe-4a25-8ad9-919d8d378345',
    '@version': '01.00.000',
    '@uri':
      '../flowproperties/01846770-4cfe-4a25-8ad9-919d8d378345_01.00.000.xml',
    'common:shortDescription': [
      { '@xml:lang': 'en', '#text': 'Number of items' },
    ],
  };
  const toxFlow = makeFlow({
    subject: {
      kind: 'flow',
      id: '33333333-3333-4333-8333-333333330099',
      version: '01.00.000',
    },
    type: 'Product',
    unit: 'Item(s)',
    property: {
      name: 'Freshwater ecotoxicity (CTUe)',
      unit: 'CTUe',
      pointer:
        '/flowDataSet/flowProperties/flowProperty/0/referenceToFlowPropertyDataSet',
      value: {
        '@type': 'flow property data set',
        '@refObjectId': '44444444-4444-4444-8444-444444444444',
        '@version': '01.00.000',
      },
    },
  });
  for (const comment of [
    '[tg_io_uom_tag=km]',
    '[tg_io_uom_tag=GJ]',
    '[tg_io_uom_tag=kg*km]',
    '[tg_io_uom_tag=m^3]',
    '[tg_io_uom_tag=kg ]',
    '[tg_io_uom_tag=]',
  ]) {
    const res = analyzeInventoryTriage({
      subject: toxFlow.subject,
      flow: toxFlow,
      numberOfItems: numberOfItemsRef,
      otherFlowUses: [
        makeExchange({ id: '9', flow: toxFlow, direction: 'Input', comment }),
      ],
    });
    assert.equal(
      res.state,
      'review_required',
      `comment="${comment}" must escalate to review_required`
    );
  }
  const validCountTag = analyzeInventoryTriage({
    subject: toxFlow.subject,
    flow: toxFlow,
    numberOfItems: numberOfItemsRef,
    otherFlowUses: [
      makeExchange({
        id: '9',
        flow: toxFlow,
        direction: 'Input',
        comment: '[tg_io_uom_tag=Item(s)]',
      }),
    ],
  });
  assert.equal(validCountTag.state, 'deterministic_fix_hint');

  // 10. Unicode case-folding (Turkish dotted İ) preserves exact UOM tag slicing
  const unicodeValidTag = analyzeInventoryTriage({
    subject: toxFlow.subject,
    flow: toxFlow,
    numberOfItems: numberOfItemsRef,
    otherFlowUses: [
      makeExchange({
        id: '9',
        flow: toxFlow,
        direction: 'Input',
        comment: 'İ [tg_io_uom_tag=Item(s)]',
      }),
    ],
  });
  assert.equal(unicodeValidTag.state, 'deterministic_fix_hint');

  const unicodeNonCountTag = analyzeInventoryTriage({
    subject: toxFlow.subject,
    flow: toxFlow,
    numberOfItems: numberOfItemsRef,
    otherFlowUses: [
      makeExchange({
        id: '9',
        flow: toxFlow,
        direction: 'Input',
        comment: 'İİİ [tg_io_uom_tag=kg] p',
      }),
    ],
  });
  assert.equal(unicodeNonCountTag.state, 'review_required');

  // 11. Unsafe numeric integers on product OR effluent reject deterministic repair
  const fullPreimages = {
    contextPreimages: [
      {
        op: 'test' as const,
        path: '/processDataSet/processInformation/dataSetInformation/common:UUID',
        value: 'proc-unsafe-op',
      },
      {
        op: 'test' as const,
        path: '/processDataSet/administrativeInformation/publicationAndOwnership/common:dataSetVersion',
        value: '01.00.000',
      },
      {
        op: 'test' as const,
        path: '/processDataSet/processInformation/quantitativeReference',
        value: { '@type': 'Reference flow(s)', referenceToReferenceFlow: '0' },
      },
    ],
    waterClosurePreimages: [
      {
        op: 'test' as const,
        path: '/processDataSet/exchanges/exchange',
        value: [],
      },
    ],
  };
  const unsafeProductInt = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-unsafe-op', version: '01.00.000' },
    referenceId: '0',
    ...fullPreimages,
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: 9007199254740992,
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '9007199254740993',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '1',
        flow: effluentFlow,
      }),
    ],
  });
  assert.equal(unsafeProductInt.state, 'review_required');
  assert.equal(
    unsafeProductInt.findings.some((f) => f.state === 'deterministic_fix_hint'),
    false
  );

  const unsafeEffluentInt = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-unsafe-op', version: '01.00.000' },
    referenceId: '0',
    ...fullPreimages,
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '9007199254740993',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: 9007199254740992,
        flow: effluentFlow,
      }),
    ],
  });
  assert.equal(unsafeEffluentInt.state, 'review_required');
  assert.equal(
    unsafeEffluentInt.findings.some(
      (f) => f.state === 'deterministic_fix_hint'
    ),
    false
  );

  // 12. Duplicate outlet IDs cannot aggregate to conceal unclosed freshwater intake
  const dupOutlets = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-dup-outlets', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '5',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '2500',
        flow: effluentFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '2500',
        flow: effluentFlow,
      }),
    ],
  });
  assert.equal(dupOutlets.state, 'review_required');
  assert.equal(dupOutlets.findings[0]!.rule, 'water_intake_unclosed');

  // 13. Negative effluent with seawater input OR non-m3 freshwater input still escalates
  const negEffluentWithSea = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-neg-eff-sea', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '10',
        flow: seawaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Output',
        resultingAmount: '-1',
        flow: effluentFlow,
      }),
    ],
  });
  assert.equal(negEffluentWithSea.state, 'review_required');
  assert.equal(negEffluentWithSea.findings[0]!.rule, 'water_intake_unclosed');

  // 14. Seawater input measured in incompatible unit (MJ) does NOT grant seawater exemption
  const mjSeawater = makeFlow({
    subject: {
      kind: 'flow',
      id: '11111111-1111-4111-8111-111111110099',
      version: '01.00.000',
    },
    type: 'Elementary',
    unit: 'MJ',
    name: 'Water, salt, ocean',
    liquid: 'seawater',
  });
  const badUnitSeaExempt = analyzeInventoryTriage({
    subject: { kind: 'process', id: 'proc-mj-sea', version: '01.00.000' },
    referenceId: '0',
    exchanges: [
      makeExchange({
        id: '0',
        direction: 'Output',
        resultingAmount: '1',
        flow: productFlow,
      }),
      makeExchange({
        id: '1',
        direction: 'Input',
        resultingAmount: '5',
        flow: freshwaterFlow,
      }),
      makeExchange({
        id: '2',
        direction: 'Input',
        resultingAmount: '10',
        flow: mjSeawater,
      }),
    ],
  });
  assert.equal(badUnitSeaExempt.state, 'review_required');
  assert.equal(badUnitSeaExempt.findings[0]!.rule, 'water_intake_unclosed');

  // 15. Compatible liquid outlet units (m3, t, L, g) close intake accurately
  for (const [unit, amount] of [
    ['m3', '4.5'],
    ['t', '4.5'],
    ['L', '4500'],
    ['g', '4500000'],
  ] as const) {
    const unitEff = makeFlow({
      subject: {
        kind: 'flow',
        id: `11111111-1111-4111-8111-1111111111${unit.length}0`,
        version: '01.00.000',
      },
      type: 'Waste',
      unit,
      name: 'Wastewater',
      liquid: 'effluent',
    });
    const res = analyzeInventoryTriage({
      subject: {
        kind: 'process',
        id: `proc-eff-${unit}`,
        version: '01.00.000',
      },
      referenceId: '0',
      exchanges: [
        makeExchange({
          id: '0',
          direction: 'Output',
          resultingAmount: '1',
          flow: productFlow,
        }),
        makeExchange({
          id: '1',
          direction: 'Input',
          resultingAmount: '5',
          flow: freshwaterFlow,
        }),
        makeExchange({
          id: '2',
          direction: 'Output',
          resultingAmount: amount,
          flow: unitEff,
        }),
      ],
    });
    assert.equal(res.state, 'pass', `effluent unit=${unit} should close`);
  }
});

test('analyzeTidasInventoryTriage rejects saline groundwater, solid water, missing QR @type, and reads raw process name for boundary', () => {
  const ugKgId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1001';
  const ugM3Id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1002';
  const fpMassId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb1001';
  const fpVolId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb1002';
  const prodId = 'cccccccc-cccc-4ccc-8ccc-cccccccc1001';
  const waterId = 'cccccccc-cccc-4ccc-8ccc-cccccccc1002';
  const wasteId = 'cccccccc-cccc-4ccc-8ccc-cccccccc1003';

  const makeUg = (id: string, unit: string) => ({
    unitGroupDataSet: {
      unitGroupInformation: {
        dataSetInformation: { 'common:UUID': id },
        quantitativeReference: { referenceToReferenceUnit: '0' },
      },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
      units: {
        unit: [{ '@dataSetInternalID': '0', name: unit, meanValue: '1' }],
      },
    },
  });
  const makeFp = (id: string, name: string, ugId: string) => ({
    flowPropertyDataSet: {
      flowPropertiesInformation: {
        dataSetInformation: {
          'common:UUID': id,
          'common:name': [{ '@xml:lang': 'en', '#text': name }],
        },
        quantitativeReference: {
          referenceToReferenceUnitGroup: {
            '@refObjectId': ugId,
            '@version': '01.00.000',
          },
        },
      },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
    },
  });
  const makeFlowDoc = (
    id: string,
    baseName: string,
    typeOfDataSet: string,
    fpId: string,
    flowPropertiesText?: string
  ) => ({
    flowDataSet: {
      flowInformation: {
        dataSetInformation: {
          'common:UUID': id,
          name: {
            baseName: [{ '@xml:lang': 'en', '#text': baseName }],
            ...(flowPropertiesText
              ? {
                  flowProperties: [
                    { '@xml:lang': 'en', '#text': flowPropertiesText },
                  ],
                }
              : {}),
          },
        },
        quantitativeReference: { referenceToReferenceFlowProperty: '0' },
      },
      modellingAndValidation: { LCIMethod: { typeOfDataSet } },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
      flowProperties: {
        flowProperty: [
          {
            '@dataSetInternalID': '0',
            meanValue: '1',
            referenceToFlowPropertyDataSet: {
              '@type': 'flow property data set',
              '@refObjectId': fpId,
              '@version': '01.00.000',
            },
          },
        ],
      },
    },
  });

  const baseRefs = [
    makeUg(ugKgId, 'kg'),
    makeUg(ugM3Id, 'm3'),
    makeFp(fpMassId, 'Mass', ugKgId),
    makeFp(fpVolId, 'Volume', ugM3Id),
    makeFlowDoc(prodId, 'Aqueous product', 'Product flow', fpMassId),
    makeFlowDoc(waterId, 'Water, river', 'Elementary flow', fpVolId),
    makeFlowDoc(wasteId, 'Wastewater', 'Waste flow', fpMassId),
  ];

  const baseProc = {
    processDataSet: {
      processInformation: {
        dataSetInformation: {
          'common:UUID': '90909090-9090-4090-8090-909090901001',
          name: {
            baseName: [{ '@xml:lang': 'en', '#text': 'Aqueous mixing' }],
          },
        },
        quantitativeReference: {
          '@type': 'Reference flow(s)',
          referenceToReferenceFlow: '0',
        },
      },
      administrativeInformation: {
        publicationAndOwnership: { 'common:dataSetVersion': '01.00.000' },
      },
      exchanges: {
        exchange: [
          {
            '@dataSetInternalID': '0',
            exchangeDirection: 'Output',
            resultingAmount: '1',
            referenceToFlowDataSet: {
              '@type': 'flow data set',
              '@refObjectId': prodId,
              '@version': '01.00.000',
            },
          },
          {
            '@dataSetInternalID': '1',
            exchangeDirection: 'Input',
            resultingAmount: '1.5',
            referenceToFlowDataSet: {
              '@type': 'flow data set',
              '@refObjectId': waterId,
              '@version': '01.00.000',
            },
          },
          {
            '@dataSetInternalID': '2',
            exchangeDirection: 'Output',
            resultingAmount: '0.5',
            referenceToFlowDataSet: {
              '@type': 'flow data set',
              '@refObjectId': wasteId,
              '@version': '01.00.000',
            },
          },
        ],
      },
    },
  };

  // Saline / brackish / solid / distribution flows must NOT trigger freshwater scaling
  const excludedFlows: Array<[string, string, string | undefined]> = [
    ['cccccccc-cccc-4ccc-8ccc-cccccccc1010', 'Saline groundwater', undefined],
    ['cccccccc-cccc-4ccc-8ccc-cccccccc1011', 'Groundwater, saline', undefined],
    ['cccccccc-cccc-4ccc-8ccc-cccccccc1012', 'Brackish groundwater', undefined],
    ['cccccccc-cccc-4ccc-8ccc-cccccccc1013', 'Groundwater', 'saline'],
    ['cccccccc-cccc-4ccc-8ccc-cccccccc1014', 'Water, solid', undefined],
    ['cccccccc-cccc-4ccc-8ccc-cccccccc1015', 'Water, saltwater', undefined],
    [
      'cccccccc-cccc-4ccc-8ccc-cccccccc1016',
      'Tap water distribution',
      undefined,
    ],
  ];
  for (const [id, name, fpText] of excludedFlows) {
    const p = structuredClone(baseProc);
    p.processDataSet.exchanges.exchange[1]!.referenceToFlowDataSet[
      '@refObjectId'
    ] = id;
    const res = analyzeTidasInventoryTriage({
      document: p,
      referenceDocuments: [
        ...baseRefs,
        makeFlowDoc(id, name, 'Elementary flow', fpVolId, fpText),
      ],
    });
    assert.equal(
      res.findings.some((f) => f.rule === 'water_intake_scale'),
      false,
      `"${name}" (${fpText ?? ''}) must not authorize freshwater scaling`
    );
  }

  // Missing or non-string quantitativeReference.@type downgrades raw repair to review_required
  for (const badType of [undefined, []] as const) {
    const p = structuredClone(baseProc);
    const qr = p.processDataSet.processInformation
      .quantitativeReference as Record<string, unknown>;
    if (badType === undefined) {
      delete qr['@type'];
    } else {
      qr['@type'] = badType;
    }
    const res = analyzeTidasInventoryTriage({
      document: p,
      referenceDocuments: baseRefs,
    });
    assert.equal(res.state, 'review_required');
    assert.equal(res.findings[0]!.rule, 'water_intake_scale');
    assert.deepEqual(res.findings[0]!.operations, []);
  }

  // Raw process name (e.g. "Yeast fermentation process") grants boundary exemption without functionalUnitOrOther
  const fermentationProc = structuredClone(baseProc);
  fermentationProc.processDataSet.processInformation.dataSetInformation.name.baseName =
    [{ '@xml:lang': 'en', '#text': 'Yeast fermentation process' }];
  fermentationProc.processDataSet.exchanges.exchange =
    fermentationProc.processDataSet.exchanges.exchange.slice(0, 2);
  fermentationProc.processDataSet.exchanges.exchange[1]!.resultingAmount =
    '2500';
  const fermRes = analyzeTidasInventoryTriage({
    document: fermentationProc,
    referenceDocuments: baseRefs,
  });
  assert.equal(fermRes.state, 'pass');
});
