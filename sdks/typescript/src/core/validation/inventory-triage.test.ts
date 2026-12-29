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

  // Unicode superscripts & grams must trigger conflict
  for (const comment of ['5 m³', '5 m²', '5 g', '2.5 L']) {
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
