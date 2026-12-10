#!/usr/bin/env python3
"""Generates SynthApp/SoulSynth.xcodeproj/project.pbxproj (app + two Audio Unit extensions:
the Soul Synth instrument and the Soul Tune pitch corrector).
Run from the SynthApp directory:  python3 ../tools/xcode/genproj.py"""
import hashlib, os

def gid(s): return hashlib.md5(s.encode()).hexdigest()[:24].upper()

APP_SWIFT = ["SoulSynthApp.swift", "ContentView.swift", "KeyboardView.swift", "AudioEngine.swift",
             "MIDIManager.swift", "BluetoothMIDIView.swift", "AudioMIDISettingsView.swift"]
APP_OTHER = ["Info.plist", "SoulSynth-mac.entitlements", "SoulSynth-appgroup.entitlements"]
SHARED_SWIFT = ["SynthModel.swift", "LayerViews.swift", "SoundEditorView.swift", "SoundLibrary.swift"]
SHARED_OTHER = ["Synth-Bridging-Header.h"]
AU_SWIFT = ["SoulSynthAudioUnit.swift", "AudioUnitViewController.swift"]
AU_OTHER = ["Info.plist", "SoulSynthAU-mac.entitlements", "SoulSynthAU-appgroup.entitlements"]
TUNE_SWIFT = ["SoulTuneAudioUnit.swift", "SoulTuneViewController.swift", "TuneView.swift"]
TUNE_OTHER = ["Info.plist", "SoulTuneAU-mac.entitlements", "SoulTune-Bridging-Header.h"]
CPP = ["SynthEngine.cpp", "Presets.cpp", "SoundFile.cpp"]
TUNE_CPP = ["PitchTune.cpp"]
HDR = ["SynthEngine.h", "SoundFile.h", "DSP.h", "Filters.h", "Voice.h", "Effects.h", "Preset.h", "PitchTune.h"]

FTYPE = {".swift": "sourcecode.swift", ".h": "sourcecode.c.h", ".cpp": "sourcecode.cpp.cpp",
         ".plist": "text.plist.xml", ".entitlements": "text.plist.entitlements"}

groups = {"SynthApp": APP_SWIFT + APP_OTHER, "Shared": SHARED_SWIFT + SHARED_OTHER,
          "SoulSynthAU": AU_SWIFT + AU_OTHER, "SoulTuneAU": TUNE_SWIFT + TUNE_OTHER, "Engine": CPP + TUNE_CPP + HDR}
gpath = {"SynthApp": "SynthApp", "Shared": "Shared", "SoulSynthAU": "SoulSynthAU", "SoulTuneAU": "SoulTuneAU", "Engine": "../Engine"}
fr = {(g, f): gid(f"fr/{g}/{f}") for g, fs in groups.items() for f in fs}

app_sources = [("SynthApp", f) for f in APP_SWIFT] + [("Shared", f) for f in SHARED_SWIFT] + [("Engine", f) for f in CPP]
au_sources = [("SoulSynthAU", f) for f in AU_SWIFT] + [("Shared", f) for f in SHARED_SWIFT] + [("Engine", f) for f in CPP]
tune_sources = [("SoulTuneAU", f) for f in TUNE_SWIFT] + [("Engine", f) for f in TUNE_CPP]
bf = {}
for t, srcs in (("app", app_sources), ("au", au_sources), ("tune", tune_sources)):
    for k in srcs: bf[(t,) + k] = gid(f"bf/{t}/{k[0]}/{k[1]}")

P = gid("project"); MG = gid("maingroup"); PG = gid("products")
APP_T = gid("target.app"); AU_T = gid("target.au"); TUNE_T = gid("target.tune")
APP_PROD = gid("app.product"); AU_PROD = gid("au.product"); TUNE_PROD = gid("tune.product")
EMBED_BF = gid("embed.appex"); EMBED_TUNE_BF = gid("embed.tune.appex"); EMBED_PHASE = gid("embed.phase")
PROXY = gid("proxy.au"); DEP = gid("dep.au"); TUNE_PROXY = gid("proxy.tune"); TUNE_DEP = gid("dep.tune")
ph = {k: gid("phase/" + k) for k in ["app.src", "app.fw", "app.res", "au.src", "au.fw", "au.res", "tune.src", "tune.fw", "tune.res"]}
CL = {k: gid("cl/" + k) for k in ["proj", "app", "au", "tune"]}
CF = {k: gid("cf/" + k) for k in ["proj.d", "proj.r", "app.d", "app.r", "au.d", "au.r", "tune.d", "tune.r"]}

L = []; a = L.append
a("// !$*UTF8*$!\n{\n\tarchiveVersion = 1;\n\tclasses = {\n\t};\n\tobjectVersion = 56;\n\tobjects = {\n\n")

a("/* Begin PBXBuildFile section */\n")
for (t, g, f), i in bf.items():
    a(f"\t\t{i} /* {f} in Sources */ = {{isa = PBXBuildFile; fileRef = {fr[(g, f)]} /* {f} */; }};\n")
a(f"\t\t{EMBED_BF} /* SoulSynthAU.appex in Embed Foundation Extensions */ = {{isa = PBXBuildFile; fileRef = {AU_PROD} /* SoulSynthAU.appex */; settings = {{ATTRIBUTES = (RemoveHeadersOnCopy, ); }}; }};\n")
a(f"\t\t{EMBED_TUNE_BF} /* SoulTuneAU.appex in Embed Foundation Extensions */ = {{isa = PBXBuildFile; fileRef = {TUNE_PROD} /* SoulTuneAU.appex */; settings = {{ATTRIBUTES = (RemoveHeadersOnCopy, ); }}; }};\n")
a("/* End PBXBuildFile section */\n\n")

a("/* Begin PBXContainerItemProxy section */\n")
a(f"\t\t{PROXY} /* PBXContainerItemProxy */ = {{\n\t\t\tisa = PBXContainerItemProxy;\n\t\t\tcontainerPortal = {P} /* Project object */;\n\t\t\tproxyType = 1;\n\t\t\tremoteGlobalIDString = {AU_T};\n\t\t\tremoteInfo = SoulSynthAU;\n\t\t}};\n")
a(f"\t\t{TUNE_PROXY} /* PBXContainerItemProxy */ = {{\n\t\t\tisa = PBXContainerItemProxy;\n\t\t\tcontainerPortal = {P} /* Project object */;\n\t\t\tproxyType = 1;\n\t\t\tremoteGlobalIDString = {TUNE_T};\n\t\t\tremoteInfo = SoulTuneAU;\n\t\t}};\n")
a("/* End PBXContainerItemProxy section */\n\n")

a("/* Begin PBXCopyFilesBuildPhase section */\n")
a(f"\t\t{EMBED_PHASE} /* Embed Foundation Extensions */ = {{\n\t\t\tisa = PBXCopyFilesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tdstPath = \"\";\n\t\t\tdstSubfolderSpec = 13;\n\t\t\tfiles = (\n\t\t\t\t{EMBED_BF} /* SoulSynthAU.appex in Embed Foundation Extensions */,\n\t\t\t\t{EMBED_TUNE_BF} /* SoulTuneAU.appex in Embed Foundation Extensions */,\n\t\t\t);\n\t\t\tname = \"Embed Foundation Extensions\";\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n")
a("/* End PBXCopyFilesBuildPhase section */\n\n")

a("/* Begin PBXFileReference section */\n")
a(f"\t\t{APP_PROD} /* SoulSynth.app */ = {{isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = SoulSynth.app; sourceTree = BUILT_PRODUCTS_DIR; }};\n")
a(f"\t\t{AU_PROD} /* SoulSynthAU.appex */ = {{isa = PBXFileReference; explicitFileType = \"wrapper.app-extension\"; includeInIndex = 0; path = SoulSynthAU.appex; sourceTree = BUILT_PRODUCTS_DIR; }};\n")
a(f"\t\t{TUNE_PROD} /* SoulTuneAU.appex */ = {{isa = PBXFileReference; explicitFileType = \"wrapper.app-extension\"; includeInIndex = 0; path = SoulTuneAU.appex; sourceTree = BUILT_PRODUCTS_DIR; }};\n")
for (g, f), i in fr.items():
    a(f"\t\t{i} /* {f} */ = {{isa = PBXFileReference; lastKnownFileType = {FTYPE[os.path.splitext(f)[1]]}; path = \"{f}\"; sourceTree = \"<group>\"; }};\n")
a("/* End PBXFileReference section */\n\n")

a("/* Begin PBXFrameworksBuildPhase section */\n")
for k in ["app.fw", "au.fw", "tune.fw"]:
    a(f"\t\t{ph[k]} /* Frameworks */ = {{\n\t\t\tisa = PBXFrameworksBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n")
a("/* End PBXFrameworksBuildPhase section */\n\n")

a("/* Begin PBXGroup section */\n")
def group(i, name, children, path=None):
    s = f"\t\t{i} /* {name} */ = {{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n"
    for c, cn in children: s += f"\t\t\t\t{c} /* {cn} */,\n"
    s += "\t\t\t);\n"
    if path: s += f"\t\t\tpath = \"{path}\";\n"
    elif name != "main": s += f"\t\t\tname = {name};\n"
    s += "\t\t\tsourceTree = \"<group>\";\n\t\t};\n"
    a(s)
GID = {g: gid("group/" + g) for g in groups}
group(MG, "main", [(GID[g], g) for g in groups] + [(PG, "Products")])
for g, fs in groups.items(): group(GID[g], g, [(fr[(g, f)], f) for f in fs], gpath[g])
group(PG, "Products", [(APP_PROD, "SoulSynth.app"), (AU_PROD, "SoulSynthAU.appex"), (TUNE_PROD, "SoulTuneAU.appex")])
a("/* End PBXGroup section */\n\n")

a("/* Begin PBXNativeTarget section */\n")
def target(i, name, cl, phases, deps, prod, prodname, ptype):
    s = f"\t\t{i} /* {name} */ = {{\n\t\t\tisa = PBXNativeTarget;\n\t\t\tbuildConfigurationList = {cl} /* Build configuration list for PBXNativeTarget \"{name}\" */;\n\t\t\tbuildPhases = (\n"
    for p, pn in phases: s += f"\t\t\t\t{p} /* {pn} */,\n"
    s += "\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n"
    for d in deps: s += f"\t\t\t\t{d} /* PBXTargetDependency */,\n"
    s += f"\t\t\t);\n\t\t\tname = {name};\n\t\t\tproductName = {name};\n\t\t\tproductReference = {prod} /* {prodname} */;\n\t\t\tproductType = \"{ptype}\";\n\t\t}};\n"
    a(s)
target(APP_T, "SoulSynth", CL["app"], [(ph["app.src"], "Sources"), (ph["app.fw"], "Frameworks"), (ph["app.res"], "Resources"), (EMBED_PHASE, "Embed Foundation Extensions")],
       [DEP, TUNE_DEP], APP_PROD, "SoulSynth.app", "com.apple.product-type.application")
target(AU_T, "SoulSynthAU", CL["au"], [(ph["au.src"], "Sources"), (ph["au.fw"], "Frameworks"), (ph["au.res"], "Resources")],
       [], AU_PROD, "SoulSynthAU.appex", "com.apple.product-type.app-extension")
target(TUNE_T, "SoulTuneAU", CL["tune"], [(ph["tune.src"], "Sources"), (ph["tune.fw"], "Frameworks"), (ph["tune.res"], "Resources")],
       [], TUNE_PROD, "SoulTuneAU.appex", "com.apple.product-type.app-extension")
a("/* End PBXNativeTarget section */\n\n")

a("/* Begin PBXProject section */\n")
a(f"""\t\t{P} /* Project object */ = {{
\t\t\tisa = PBXProject;
\t\t\tattributes = {{
\t\t\t\tBuildIndependentTargetsInParallel = 1;
\t\t\t\tLastSwiftUpdateCheck = 1500;
\t\t\t\tLastUpgradeCheck = 1500;
\t\t\t\tTargetAttributes = {{
\t\t\t\t\t{APP_T} = {{
\t\t\t\t\t\tCreatedOnToolsVersion = 15.0;
\t\t\t\t\t}};
\t\t\t\t\t{AU_T} = {{
\t\t\t\t\t\tCreatedOnToolsVersion = 15.0;
\t\t\t\t\t}};
\t\t\t\t\t{TUNE_T} = {{
\t\t\t\t\t\tCreatedOnToolsVersion = 15.0;
\t\t\t\t\t}};
\t\t\t\t}};
\t\t\t}};
\t\t\tbuildConfigurationList = {CL['proj']} /* Build configuration list for PBXProject "SoulSynth" */;
\t\t\tcompatibilityVersion = "Xcode 14.0";
\t\t\tdevelopmentRegion = en;
\t\t\thasScannedForEncodings = 0;
\t\t\tknownRegions = (
\t\t\t\ten,
\t\t\t\tBase,
\t\t\t);
\t\t\tmainGroup = {MG};
\t\t\tproductRefGroup = {PG} /* Products */;
\t\t\tprojectDirPath = "";
\t\t\tprojectRoot = "";
\t\t\ttargets = (
\t\t\t\t{APP_T} /* SoulSynth */,
\t\t\t\t{AU_T} /* SoulSynthAU */,
\t\t\t\t{TUNE_T} /* SoulTuneAU */,
\t\t\t);
\t\t}};
""")
a("/* End PBXProject section */\n\n")

a("/* Begin PBXResourcesBuildPhase section */\n")
for k in ["app.res", "au.res", "tune.res"]:
    a(f"\t\t{ph[k]} /* Resources */ = {{\n\t\t\tisa = PBXResourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n")
a("/* End PBXResourcesBuildPhase section */\n\n")

a("/* Begin PBXSourcesBuildPhase section */\n")
for k, t, srcs in (("app.src", "app", app_sources), ("au.src", "au", au_sources), ("tune.src", "tune", tune_sources)):
    s = f"\t\t{ph[k]} /* Sources */ = {{\n\t\t\tisa = PBXSourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n"
    for g, f in srcs: s += f"\t\t\t\t{bf[(t, g, f)]} /* {f} in Sources */,\n"
    s += "\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n"
    a(s)
a("/* End PBXSourcesBuildPhase section */\n\n")

a("/* Begin PBXTargetDependency section */\n")
a(f"\t\t{DEP} /* PBXTargetDependency */ = {{\n\t\t\tisa = PBXTargetDependency;\n\t\t\ttarget = {AU_T} /* SoulSynthAU */;\n\t\t\ttargetProxy = {PROXY} /* PBXContainerItemProxy */;\n\t\t}};\n")
a(f"\t\t{TUNE_DEP} /* PBXTargetDependency */ = {{\n\t\t\tisa = PBXTargetDependency;\n\t\t\ttarget = {TUNE_T} /* SoulTuneAU */;\n\t\t\ttargetProxy = {TUNE_PROXY} /* PBXContainerItemProxy */;\n\t\t}};\n")
a("/* End PBXTargetDependency section */\n\n")

a("/* Begin XCBuildConfiguration section */\n")
def cfg(i, name, settings):
    s = f"\t\t{i} /* {name} */ = {{\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {{\n"
    for k in sorted(settings):
        key = f'"{k}"' if any(c in k for c in "[]=*") else k
        s += f"\t\t\t\t{key} = {settings[k]};\n"
    s += f"\t\t\t}};\n\t\t\tname = {name};\n\t\t}};\n"
    a(s)
def plist_list(*items):
    return "(\n" + "".join(f"\t\t\t\t\t\"{x}\",\n" for x in items) + "\t\t\t\t)"
common = {
    "ALWAYS_SEARCH_USER_PATHS": "NO", "CLANG_ANALYZER_NONNULL": "YES", "CLANG_CXX_LANGUAGE_STANDARD": '"c++17"',
    "CLANG_ENABLE_MODULES": "YES", "CLANG_ENABLE_OBJC_ARC": "YES", "COPY_PHASE_STRIP": "NO",
    "ENABLE_STRICT_OBJC_MSGSEND": "YES", "GCC_C_LANGUAGE_STANDARD": "gnu17",
    "IPHONEOS_DEPLOYMENT_TARGET": "16.0", "SDKROOT": "iphoneos", "SWIFT_VERSION": "5.0",
}
cfg(CF["proj.d"], "Debug", {**common, "DEBUG_INFORMATION_FORMAT": "dwarf", "ENABLE_TESTABILITY": "YES", "ONLY_ACTIVE_ARCH": "YES",
    "SWIFT_ACTIVE_COMPILATION_CONDITIONS": "DEBUG", "SWIFT_OPTIMIZATION_LEVEL": '"-Onone"',
    "GCC_PREPROCESSOR_DEFINITIONS": plist_list("DEBUG=1", "$(inherited)")})
cfg(CF["proj.r"], "Release", {**common, "DEBUG_INFORMATION_FORMAT": '"dwarf-with-dsym"', "ENABLE_NS_ASSERTIONS": "NO",
    "VALIDATE_PRODUCT": "YES", "SWIFT_COMPILATION_MODE": "wholemodule", "SWIFT_OPTIMIZATION_LEVEL": '"-O"'})
shared_target = {
    "CODE_SIGN_STYLE": "Automatic", "CURRENT_PROJECT_VERSION": "1", "DEVELOPMENT_TEAM": '""',
    "GENERATE_INFOPLIST_FILE": "YES", "MARKETING_VERSION": "1.0", "PRODUCT_NAME": '"$(TARGET_NAME)"',
    "SWIFT_EMIT_LOC_STRINGS": "YES", "SWIFT_OBJC_BRIDGING_HEADER": '"Shared/Synth-Bridging-Header.h"',
    "HEADER_SEARCH_PATHS": '"$(SRCROOT)/../Engine"', "TARGETED_DEVICE_FAMILY": '"1,2"',
    # The DSP must be optimised even in Debug or 4 layers of pads can glitch.
    "GCC_OPTIMIZATION_LEVEL": "3",
    "INFOPLIST_KEY_CFBundleDisplayName": '"Soul Synth"',
    # Mac: built with Mac Catalyst (works on Intel and Apple Silicon), signed to run
    # locally so no paid developer account is needed, sandboxed as macOS requires for
    # Audio Unit extensions.
    "SUPPORTS_MACCATALYST": "YES",
    "DERIVE_MACCATALYST_PRODUCT_BUNDLE_IDENTIFIER": "NO",
    "CODE_SIGN_IDENTITY[sdk=macosx*]": '"-"',
    "CODE_SIGN_STYLE[sdk=macosx*]": "Manual",
    # iOS with a free Apple ID: App Groups aren't allowed, so no entitlements on iOS.
    # With a paid account, set CODE_SIGN_ENTITLEMENTS to the *-appgroup files to share
    # My Sounds between the app and the plug-in.
}
app = {**shared_target,
    "INFOPLIST_FILE": "SynthApp/Info.plist", "CODE_SIGN_ENTITLEMENTS[sdk=macosx*]": "SynthApp/SoulSynth-mac.entitlements",
    "PRODUCT_BUNDLE_IDENTIFIER": "com.example.SoulSynth",
    "INFOPLIST_KEY_UIApplicationSceneManifest_Generation": "YES",
    "INFOPLIST_KEY_UIApplicationSupportsIndirectInputEvents": "YES",
    "INFOPLIST_KEY_UILaunchScreen_Generation": "YES",
    "INFOPLIST_KEY_UISupportedInterfaceOrientations_iPad": '"UIInterfaceOrientationPortrait UIInterfaceOrientationPortraitUpsideDown UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight"',
    "INFOPLIST_KEY_UISupportedInterfaceOrientations_iPhone": '"UIInterfaceOrientationPortrait UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight"',
    "INFOPLIST_KEY_NSBluetoothAlwaysUsageDescription": '"Bluetooth is used to connect wireless MIDI keyboards and controllers."',
    "LD_RUNPATH_SEARCH_PATHS": plist_list("$(inherited)", "@executable_path/Frameworks"),
}
au = {**shared_target,
    "INFOPLIST_FILE": "SoulSynthAU/Info.plist", "CODE_SIGN_ENTITLEMENTS[sdk=macosx*]": "SoulSynthAU/SoulSynthAU-mac.entitlements",
    "PRODUCT_BUNDLE_IDENTIFIER": "com.example.SoulSynth.AU", "SKIP_INSTALL": "YES",
    "APPLICATION_EXTENSION_API_ONLY": "YES",
    "LD_RUNPATH_SEARCH_PATHS": plist_list("$(inherited)", "@executable_path/Frameworks", "@executable_path/../../Frameworks"),
}
cfg(CF["app.d"], "Debug", app); cfg(CF["app.r"], "Release", app)
tune = {**au,
    "INFOPLIST_FILE": "SoulTuneAU/Info.plist", "CODE_SIGN_ENTITLEMENTS[sdk=macosx*]": "SoulTuneAU/SoulTuneAU-mac.entitlements",
    "PRODUCT_BUNDLE_IDENTIFIER": "com.example.SoulSynth.Tune",
    "SWIFT_OBJC_BRIDGING_HEADER": '"SoulTuneAU/SoulTune-Bridging-Header.h"',
    "INFOPLIST_KEY_CFBundleDisplayName": '"Soul Tune"',
}
cfg(CF["au.d"], "Debug", au); cfg(CF["au.r"], "Release", au)
cfg(CF["tune.d"], "Debug", tune); cfg(CF["tune.r"], "Release", tune)
a("/* End XCBuildConfiguration section */\n\n")

a("/* Begin XCConfigurationList section */\n")
for k, name, d, r in (("proj", 'PBXProject "SoulSynth"', "proj.d", "proj.r"), ("app", 'PBXNativeTarget "SoulSynth"', "app.d", "app.r"),
                      ("au", 'PBXNativeTarget "SoulSynthAU"', "au.d", "au.r"), ("tune", 'PBXNativeTarget "SoulTuneAU"', "tune.d", "tune.r")):
    a(f"\t\t{CL[k]} /* Build configuration list for {name} */ = {{\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t{CF[d]} /* Debug */,\n\t\t\t\t{CF[r]} /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t}};\n")
a("/* End XCConfigurationList section */\n\t};\n\trootObject = " + P + " /* Project object */;\n}\n")

# sanity: every referenced file exists
for g, fs in groups.items():
    for f in fs:
        assert os.path.exists(os.path.join(gpath[g], f)), f"missing {gpath[g]}/{f}"
os.makedirs("SoulSynth.xcodeproj", exist_ok=True)
open("SoulSynth.xcodeproj/project.pbxproj", "w").write("".join(L))

ref = f"""<BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "{APP_T}"
               BuildableName = "SoulSynth.app"
               BlueprintName = "SoulSynth"
               ReferencedContainer = "container:SoulSynth.xcodeproj">
            </BuildableReference>"""
scheme = f"""<?xml version="1.0" encoding="UTF-8"?>
<Scheme LastUpgradeVersion = "1500" version = "1.7">
   <BuildAction parallelizeBuildables = "YES" buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry buildForTesting = "YES" buildForRunning = "YES" buildForProfiling = "YES" buildForArchiving = "YES" buildForAnalyzing = "YES">
            {ref}
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <TestAction buildConfiguration = "Debug" selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB" shouldUseLaunchSchemeArgsEnv = "YES">
   </TestAction>
   <LaunchAction buildConfiguration = "Debug" selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB" launchStyle = "0" useCustomWorkingDirectory = "NO" ignoresPersistentStateOnLaunch = "NO" debugDocumentVersioning = "YES" debugServiceExtension = "internal" allowLocationSimulation = "YES">
      <BuildableProductRunnable runnableDebuggingMode = "0">
         {ref}
      </BuildableProductRunnable>
   </LaunchAction>
   <ProfileAction buildConfiguration = "Release" shouldUseLaunchSchemeArgsEnv = "YES" savedToolIdentifier = "" useCustomWorkingDirectory = "NO" debugDocumentVersioning = "YES">
      <BuildableProductRunnable runnableDebuggingMode = "0">
         {ref}
      </BuildableProductRunnable>
   </ProfileAction>
   <AnalyzeAction buildConfiguration = "Debug">
   </AnalyzeAction>
   <ArchiveAction buildConfiguration = "Release" revealArchiveInOrganizer = "YES">
   </ArchiveAction>
</Scheme>
"""
os.makedirs("SoulSynth.xcodeproj/xcshareddata/xcschemes", exist_ok=True)
open("SoulSynth.xcodeproj/xcshareddata/xcschemes/SoulSynth.xcscheme", "w").write(scheme)
print("wrote SoulSynth.xcodeproj/project.pbxproj")
