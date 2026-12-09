# Real-world STEP files used in the M0 geometry spike

Not checked in (third-party files). Fetch them to re-run `run_real.mjs`:

- CAx-IF and other test files: https://github.com/kovacsv/occt-import-js, folder `test/testfiles/` (cloned 2026-12-09).
- FreeCAD parts library: https://github.com/FreeCAD/FreeCAD-library at commit `abe9eaf5243196137c68b25dda740b30dae6a423`, raw downloads; files prefixed `fcl-commercial__` (non-OpenCascade exporters) and `fcl-freecad__` (older OpenCascade versions).

Assembly files that only reference other files (0 faces) are skipped by the runner.

| File | Exporter (preprocessor / originating system) |
|---|---|
| as1-oc-214.stp | Release Version  Jun 30 2008 / Open CASCADE 6.1 |
| as1-tu-203.stp | THEOREM SOLUTIONS GCO -> AP203 E2 PREPROCESSOR 10.0.053 / UG |
| as1_pe_203.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| conical-surface.step | ST-DEVELOPER v20 / Autodesk Translation Framework v13.14.0.145 |
| cube-in.step | Open CASCADE STEP processor 7.6 / FreeCAD |
| dm1-id-214.stp | I-DEAS Master Series 9 / UNIX |
| dm1-oc-214.stp | Release Version  Jun 30 2008 / Open CASCADE 6.1 |
| dm1-pe-214.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008490 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008490 |
| fcl-commercial__Avare_rulo.step | SwSTEP 2.0 / SolidWorks 2008 |
| fcl-commercial__Ayar_saci_180.stp | unknown preprocess / ACIS |
| fcl-commercial__MIT_E_Vent_Pre_Production_Model.step | ST-DEVELOPER v18 / Autodesk Translation Framework v8.12.0.6 |
| fcl-commercial__MIT_E_Vent_T-Slot.STEP | SwSTEP 2.0 / SolidWorks 2019 |
| fcl-commercial__PM-16-50-CYLINDER.STEP | SwSTEP 2.0 / SolidWorks 2010 |
| fcl-commercial__PM-25-100-CYLINDER.STEP | SwSTEP 2.0 / SolidWorks 2010 |
| fcl-commercial__PM-8-80-CYLINDER.STEP | SwSTEP 2.0 / SolidWorks 2010 |
| fcl-commercial__VALVULA_5-2_VIAS_PNEUMATICA_SIMPLES_SOLENOIDE.STEP | SwSTEP 2.0 / SolidWorks 2017 |
| fcl-freecad__Angle_Bar_L80x80x8_EN10056_S235JR.step | Open CASCADE STEP processor 6.8 / FreeCAD |
| fcl-freecad__DIN127_CLASS_B_M8GrowerWasher.step | Open CASCADE STEP processor 6.8 / FreeCAD |
| fcl-freecad__HE-M-Profile_360_DIN1025-4_S235JR.step | Open CASCADE STEP processor 6.8 / FreeCAD |
| fcl-freecad__M80LooseMin.step | Open CASCADE STEP processor 7.3 / FreeCAD |
| fcl-freecad__Rectangular_hollow_section_250x150x16_EN10219_S235JRH.step | Open CASCADE STEP processor 6.8 / FreeCAD |
| fcl-freecad__Screw_M5x35_ISO4762_8_8_A2K.step | Open CASCADE STEP processor 6.8 / FreeCAD |
| fcl-freecad__Screw_M8x200_ISO4762_8_8_A2K.step | Open CASCADE STEP processor 6.8 / FreeCAD |
| fcl-freecad__Sprocket_ISO606_simplex_8x3_0_z38.step | Open CASCADE STEP processor 7.4 / FreeCAD |
| fcl-freecad__Square_hollow_section_150x150x12_EN10219_S235JRH.step | Open CASCADE STEP processor 6.8 / FreeCAD |
| fcl-freecad__U_1_1s4NormalMean.step | Open CASCADE STEP processor 7.3 / FreeCAD |
| fcl-freecad__U_1_1s8NormalMin.step | Open CASCADE STEP processor 7.3 / FreeCAD |
| fcl-freecad__U_3s8CloseMin.step | Open CASCADE STEP processor 7.3 / FreeCAD |
| fcl-freecad__fan-50x50mm.step | Open CASCADE STEP processor 6.7 / FreeCAD |
| fcl-freecad__makerbeam_60mm.stp | Open CASCADE STEP processor 7.3 / FreeCAD |
| inventor_cube_10x10.stp | ST-DEVELOPER v17 / Autodesk Inventor 2019 |
| io1-cm-214.stp | CoCreate Modeling STEP processor for AP214 (Solid Model) / CoCreate Modeling 16.00  06-May-2008 (C) Parametric Technology GmbH |
| io1-tu-203.stp | THEOREM SOLUTIONS GCO -> AP203 E2 PREPROCESSOR 10.0.053 / UG |
| nx8_cube.stp | ST-DEVELOPER v14 / SIEMENS PLM Software NX 8.0 |
| rounded-cube.step | Open CASCADE STEP processor 7.6 / FreeCAD |
| s1-c5-214__FOOT.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-c5-214__FOOT_BACK_000.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-c5-214__FOOT_FRONT_000.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-c5-214__HEAD.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-c5-214__HEAD_BACK.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-c5-214__HEAD_FRONT.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-c5-214__MAINBODY.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-c5-214__MAINBODY_BACK.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-c5-214__MAINBODY_FRONT.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-c5-214__TAIL.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-c5-214__TAIL_MIDDLE_PART.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-c5-214__TAIL_TURBINE.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-c5-214__s1-c5-214.stp | CATIA Version 5 Release 19 SP 1 (IN-PROTO) / CATIA V5 STEP AP214 |
| s1-tu-203__footback.stp | THEOREM SOLUTIONS GCO -> AP203 E2 PREPROCESSOR 10.0.053 / UG |
| s1-tu-203__footfront.stp | THEOREM SOLUTIONS GCO -> AP203 E2 PREPROCESSOR 10.0.053 / UG |
| s1-tu-203__headback.stp | THEOREM SOLUTIONS GCO -> AP203 E2 PREPROCESSOR 10.0.053 / UG |
| s1-tu-203__headfront.stp | THEOREM SOLUTIONS GCO -> AP203 E2 PREPROCESSOR 10.0.053 / UG |
| s1-tu-203__mainbodyback.stp | THEOREM SOLUTIONS GCO -> AP203 E2 PREPROCESSOR 10.0.053 / UG |
| s1-tu-203__mainbodyfront.stp | THEOREM SOLUTIONS GCO -> AP203 E2 PREPROCESSOR 10.0.053 / UG |
| s1-tu-203__s1-tu-203.stp | THEOREM SOLUTIONS GCO -> AP203 E2 PREPROCESSOR 10.0.053 / UG |
| s1-tu-203__tailmiddlepart.stp | THEOREM SOLUTIONS GCO -> AP203 E2 PREPROCESSOR 10.0.053 / UG |
| s1-tu-203__tailturbine.stp | THEOREM SOLUTIONS GCO -> AP203 E2 PREPROCESSOR 10.0.053 / UG |
| s1_pe_214__foot_asm.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| s1_pe_214__foot_back_prt.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| s1_pe_214__foot_front_prt.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| s1_pe_214__head_asm.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| s1_pe_214__head_back_prt.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| s1_pe_214__head_front_prt.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| s1_pe_214__main_body_back_prt.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| s1_pe_214__main_body_front_prt.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| s1_pe_214__mainbody_asm.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| s1_pe_214__s1_pe_214.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| s1_pe_214__tail_asm.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| s1_pe_214__tail_middle_part_prt.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| s1_pe_214__tail_turbine_prt.stp | PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 / PRO/ENGINEER BY PARAMETRIC TECHNOLOGY CORPORATION, 2008340 |
| sg1-c5-214.stp | CATIA Version 5 Release 20 SP 4 (IN-10) / CATIA V5 STEP AP214 |
