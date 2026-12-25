"""Test-only augmentation of an expendable iOS Simulator Debug checkout.
The calling workflow must restore SceneDelegate.swift and generated files on EXIT.
Never build a production archive from this temporary test hook.
"""
from pathlib import Path
import subprocess,tempfile
p=Path('ios/App/App/SceneDelegate.swift')
source=p.read_text()
if 'installMeetingNativeTestControls()' in source:raise RuntimeError('Meeting test hook already installed')
if 'import WebKit' not in source:source=source.replace('import UIKit','import UIKit\nimport WebKit',1)
# Add after native registration and safe-root attachment, not before.
needle='workspaceDevice.install(webView:webView,presenter:self)'
assert source.count(needle)==1
source=source.replace(needle,needle+'''
#if DEBUG && targetEnvironment(simulator)
            if ProcessInfo.processInfo.arguments.contains("--som-meeting-native-test") {
                DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
                    self?.installMeetingNativeTestControls()
                }
            }
#endif
''')
method=r'''
#if DEBUG && targetEnvironment(simulator)
    @MainActor private func installMeetingNativeTestControls() {
        guard let loaded = webView, let file = Bundle.main.url(forResource:"meeting-native-probe",withExtension:"js",subdirectory:"public"), let script=try? String(contentsOf:file,encoding:.utf8) else { return }
        let panel=UIStackView();panel.axis = .vertical;panel.spacing=4;panel.backgroundColor = .systemBackground
        panel.translatesAutoresizingMaskIntoConstraints=false
        let marker=UILabel();marker.text="READY";marker.accessibilityIdentifier="MeetingNativeCIResult";marker.isAccessibilityElement=true;marker.numberOfLines=3;marker.font=UIFont.systemFont(ofSize:10)
        panel.addArrangedSubview(marker)
        for stage in ["speech","qwen","start","background","pause","resume","stop","purge"] {
            let button=UIButton(type:.system);button.setTitle(stage,for:.normal);button.accessibilityIdentifier="MeetingNativeCI-"+stage
            button.addAction(UIAction{_ in
                marker.text="RUN "+stage
                loaded.callAsyncJavaScript("window.__meetingNativeStage=stage;return await eval(script);",arguments:["stage":stage,"script":script],in:nil,contentWorld:.page){result in
                    DispatchQueue.main.async {
                        switch result {
                        case .success(let value):
                            if let dictionary=value as? [String:Any],dictionary["ok"] as? Bool==true {
                                marker.text="PASS "+stage+" "+String(describing:dictionary)
                            } else { marker.text="FAIL "+stage+" invalid actual probe result" }
                        case .failure(let error):marker.text="FAIL "+stage+" "+error.localizedDescription
                        }
                    }
                }
            },for:.touchUpInside)
            panel.addArrangedSubview(button)
        }
        view.addSubview(panel)
        NSLayoutConstraint.activate([panel.leadingAnchor.constraint(equalTo:view.safeAreaLayoutGuide.leadingAnchor,constant:6),panel.topAnchor.constraint(equalTo:view.safeAreaLayoutGuide.topAnchor,constant:6),panel.widthAnchor.constraint(equalToConstant:210)])
    }
#endif
'''
anchor='\n}\n\nclass SceneDelegate:'
assert source.count(anchor)==1
source=source.replace(anchor,method+anchor)
p.write_text(source)
public=Path('ios/App/App/public');public.mkdir(exist_ok=True)
(public/'meeting-native-probe.js').write_bytes(Path('tests/meeting-native-probe.js').read_bytes())

# Short system-synthesized fixture, no user audio, no performance benchmark.
with tempfile.TemporaryDirectory() as temp:
    source=Path(temp)/'synthetic.aiff'
    subprocess.run(['say','-o',str(source),'Robot safety notes are ready.'],check=True)
    subprocess.run(['afconvert','-f','WAVE','-d','LEI16@16000','-c','1',str(source),str(public/'meeting-ci-speech.wav')],check=True)
