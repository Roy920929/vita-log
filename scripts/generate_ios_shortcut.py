#!/usr/bin/env python3
"""
Generate an unsigned binary plist Apple Shortcut (.shortcut) for VITA log
localized for Traditional Chinese iOS HealthKit.

Strictly 6 actions (no trailing output action):
1. Find Health Samples: 步數 (Start Date is Today)
2. Calculate Statistics (Sum) -> steps sum
3. Find Health Samples: 動態能量 (Start Date is Today)
4. Calculate Statistics (Sum) -> activeKcal sum
5. Dictionary: { "steps": <steps sum>, "activeKcal": <activeKcal sum> }
6. Copy Dictionary to Clipboard

Usage:
    python3 scripts/generate_ios_shortcut.py /tmp/unsigned.shortcut
"""

import os
import plistlib
import sys
import uuid


def _make_today_start_date_filter() -> dict:
    return {
        "Value": {
            "WFActionParameterFilterPrefix": 1,
            "WFActionParameterFilterTemplates": [
                {
                    "Operator": 1003,
                    "Property": "Start Date",
                    "Removable": True,
                    "Values": {"Unit": 16},
                }
            ],
        },
        "WFSerializationType": "WFContentPredicateTableTemplate",
    }


def _make_health_today_query(sample_type: str, action_uuid: str) -> dict:
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.filter.health.quantity",
        "WFWorkflowActionParameters": {
            "UUID": action_uuid,
            "WFContentItemClass": "WFHKSampleContentItem",
            "WFHKSampleFilteringType": sample_type,
            "WFContentItemFilter": _make_today_start_date_filter(),
        },
    }


def _make_sum_statistics(source_uuid: str, action_uuid: str) -> dict:
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.statistics",
        "WFWorkflowActionParameters": {
            "UUID": action_uuid,
            "WFStatisticsOperation": "Sum",
            "WFInput": {
                "Value": {
                    "OutputName": "健康樣本",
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
                        "OutputName": "統計資料",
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
    uuid_step_query = str(uuid.uuid4()).upper()
    uuid_step_sum = str(uuid.uuid4()).upper()
    uuid_kcal_query = str(uuid.uuid4()).upper()
    uuid_kcal_sum = str(uuid.uuid4()).upper()
    uuid_dict = str(uuid.uuid4()).upper()

    actions = [
        # 1. Query today's steps (步數)
        _make_health_today_query("步數", uuid_step_query),
        # 2. Sum today's steps
        _make_sum_statistics(uuid_step_query, uuid_step_sum),
        # 3. Query today's active energy (動態能量)
        _make_health_today_query("動態能量", uuid_kcal_query),
        # 4. Sum today's active energy
        _make_sum_statistics(uuid_kcal_query, uuid_kcal_sum),
        # 5. Build JSON dictionary { steps, activeKcal }
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.dictionary",
            "WFWorkflowActionParameters": {
                "UUID": uuid_dict,
                "WFItems": {
                    "Value": {
                        "WFDictionaryFieldValueItems": [
                            _make_dict_number_item("steps", uuid_step_sum),
                            _make_dict_number_item("activeKcal", uuid_kcal_sum),
                        ]
                    },
                    "WFSerializationType": "WFDictionaryFieldValue",
                },
            },
        },
        # 6. Copy dictionary to clipboard (no trailing output action)
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.setclipboard",
            "WFWorkflowActionParameters": {
                "WFInput": {
                    "Value": {
                        "OutputName": "詞典",
                        "OutputUUID": uuid_dict,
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
