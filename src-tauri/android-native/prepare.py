from pathlib import Path
import shutil
import xml.etree.ElementTree as ET

base = Path(__file__).resolve().parent
main = base.parent / "gen/android/app/src/main"
package = main / "java/com/wworm92/termsh"
package.mkdir(parents=True, exist_ok=True)
shutil.copyfile(base / "TermshBridgePlugin.kt", package / "TermshBridgePlugin.kt")

ns = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", ns)
def a(s): return "{" + ns + "}" + s
manifest = main / "AndroidManifest.xml"
tree = ET.parse(manifest)
root = tree.getroot()
if not any(p.get(a("name")) == "android.permission.REQUEST_INSTALL_PACKAGES" for p in root.findall("uses-permission")):
    root.insert(0, ET.Element("uses-permission", {a("name"): "android.permission.REQUEST_INSTALL_PACKAGES"}))
if not any(p.get(a("name")) == "android.permission.MANAGE_EXTERNAL_STORAGE" for p in root.findall("uses-permission")):
    root.insert(0, ET.Element("uses-permission", {a("name"): "android.permission.MANAGE_EXTERNAL_STORAGE"}))
application = root.find("application")
assert application is not None
# Keep the WebView and remote sessions alive when Android rotates the launcher activity.
for activity in application.findall("activity"):
    if (activity.get(a("name")) or "").endswith("MainActivity"):
        changes = list(filter(None, (activity.get(a("configChanges")) or "").split("|")))
        for change in ("orientation", "screenSize", "screenLayout", "keyboardHidden"):
            if change not in changes:
                changes.append(change)
        activity.set(a("configChanges"), "|".join(changes))
provider_name = "com.wworm92.termsh.TermshUpdateFileProvider"
if not any(p.get(a("name")) == provider_name for p in application.findall("provider")):
    provider = ET.SubElement(application, "provider", {
        a("name"): provider_name, a("authorities"): "${applicationId}.updates",
        a("exported"): "false", a("grantUriPermissions"): "true"
    })
    ET.SubElement(provider, "meta-data", {a("name"): "android.support.FILE_PROVIDER_PATHS", a("resource"): "@xml/termsh_update_paths"})
tree.write(manifest, encoding="utf-8", xml_declaration=True)
xml = main / "res/xml"
xml.mkdir(parents=True, exist_ok=True)
(xml / "termsh_update_paths.xml").write_text('<paths><cache-path name="updates" path="updates/" /></paths>\n')
rules = main.parent.parent / "proguard-rules.pro"
if rules.exists():
    with rules.open("a") as out:
        out.write("\n-keep class com.wworm92.termsh.TermshBridgePlugin { *; }\n-keep class com.wworm92.termsh.InstallArgs { *; }\n-keep class com.wworm92.termsh.CopyArgs { *; }\n-keep class com.wworm92.termsh.RemoteFullscreenArgs { *; }\n")
