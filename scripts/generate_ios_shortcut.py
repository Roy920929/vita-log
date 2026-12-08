#!/usr/bin/env python3
"""
Generate an unsigned binary plist Apple Shortcut (.shortcut) for VITA log.

Actions:
1. Find Health Samples: Step Count (Start Date is Today) -> Calculate Statistics (Sum)
2. Find Health Samples: Active Energy (Start Date is Today) -> Calculate Statistics (Sum)
3. Dictionary: { "steps": <Step Sum>, "activeKcal": <Active Energy Sum> }
4. Copy Dictionary to Clipboard

Usage:
    python3 scripts/generate_ios_shortcut.py /tmp/unsigned.shortcut
"""

import os
import plistlib
import sys
import uuid


def _make_health_today_query(sample_type: str, unit: str, action_uuid: str) -> dict:
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.filter.health.quantity",
        "WFWorkflowActionParameters": {
            "UUID": action_uuid,
            "WFContentItemFilter": {
                "Value": {
                    "WFActionParameterFilterPrefix": 1,
                    "WFContentPredicateBoundedDate": False,
                    "WFActionParameterFilterTemplates": [
                        {
                            "Operator": 4,
                            "Property": "Type",
                            "Removable": False,
                            "Values": {
                                "Enumeration": {
                                    "Value": sample_type,
                                    "WFSerializationType": "WFStringSubstitutableState",
                                }
                            },
                        },
                        {
                            "Operator": 1002,
                            "Property": "Start Date",
                            "Removable": True,
                            "Values": {
                                "Unit": 16,
                            },
                        },
                    ],
                },
                "WFSerializationType": "WFContentPredicateTableTemplate",
            },
            "WFContentItemSortOrder": "Oldest First",
            "WFContentItemSortProperty": "Start Date",
            "WFHKSampleFilteringGroupBy": "None",
            "WFHKSampleFilteringUnit": unit,
        },
    }


def _make_sum_statistics(source_uuid: str, action_uuid: str) -> dict:
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.statistics",
        "WFWorkflowActionParameters": {
            "UUID": action_uuid,
            "WFStatisticsOperation": "Sum",
            "Input": {
                "Value": {
                    "OutputName": "Health Samples",
                    "OutputUUID": source_uuid,
                    "Type": "ActionOutput",
                },
                "WFSerializationType": "WFTextTokenAttachment",
            },
        },
    }


def _make_dict_number_item(key: str, source_uuid: str) -> dict:
    return {
        "WFItemType": 3,
        "WFKey": {
            "Value": {
                "attachmentsByRange": {},
                "string": key,
            },
            "WFSerializationType": "WFTextTokenString",
        },
        "WFValue": {
            "Value": {
                "attachmentsByRange": {
                    "{0, 1}": {
                        "OutputName": "Statistics",
                        "OutputUUID": source_uuid,
                        "Type": "ActionOutput",
                    }
                },
                "string": "\ufffc",
            },
            "WFSerializationType": "WFTextTokenString",
        },
    }


def build_vita_shortcut_plist() -> dict:
    steps_query_uuid = str(uuid.uuid4()).upper()
    steps_sum_uuid = str(uuid.uuid4()).upper()
    energy_query_uuid = str(uuid.uuid4()).upper()
    energy_sum_uuid = str(uuid.uuid4()).upper()
    dict_uuid = str(uuid.uuid4()).upper()

    actions = [
        # 1. Today's Step Count -> Sum
        _make_health_today_query("Step Count", "count", steps_query_uuid),
        _make_sum_statistics(steps_query_uuid, steps_sum_uuid),
        # 2. Today's Active Energy -> Sum
        _make_health_today_query("Active Energy", "kcal", energy_query_uuid),
        _make_sum_statistics(energy_query_uuid, energy_sum_uuid),
        # 3. Dictionary { steps, activeKcal }
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.dictionary",
            "WFWorkflowActionParameters": {
                "UUID": dict_uuid,
                "WFItems": {
                    "Value": {
                        "WFDictionaryFieldValueItems": [
                            _make_dict_number_item("steps", steps_sum_uuid),
                            _make_dict_number_item("activeKcal", energy_sum_uuid),
                        ]
                    },
                    "WFSerializationType": "WFDictionaryFieldValue",
                },
            },
        },
        # 4. Copy to Clipboard
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.setclipboard",
            "WFWorkflowActionParameters": {
                "WFInput": {
                    "Value": {
                        "OutputName": "Dictionary",
                        "OutputUUID": dict_uuid,
                        "Type": "ActionOutput",
                    },
                    "WFSerializationType": "WFTextTokenAttachment",
                }
            },
        },
    ]

    return {
        "WFWorkflowActions": actions,
        "WFWorkflowClientVersion": "2605.0.5",
        "WFWorkflowHasShortcutInputVariables": False,
        "WFWorkflowIcon": {
            "WFWorkflowIconGlyphNumber": 59761,
            "WFWorkflowIconStartColor": 4282601983,
        },
        "WFWorkflowImportQuestions": [],
        "WFWorkflowInputContentItemClasses": [
            "WFStringContentItem",
            "WFNumberContentItem",
        ],
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowTypes": ["NCWidget", "WatchKit"],
    }


def main() -> None:
    if len(sys.argv) < 2 or not sys.argv[1].strip():
        raise SystemExit("Usage: python3 scripts/generate_ios_shortcut.py <output_path>")

    output_path = os.path.abspath(sys.argv[1])
    parent_dir = os.path.dirname(output_path)
    if parent_dir:
        os.makedirs(parent_dir, exist_ok=True)

    workflow = build_vita_shortcut_plist()
    with open(output_path, "wb") as fp:
        plistlib.dump(workflow, fp, fmt=plistlib.FMT_BINARY)

    size = os.path.getsize(output_path)
    print(f"Generated unsigned iOS shortcut plist: {output_path} ({size} bytes)")


if __name__ == "__main__":
    main()
