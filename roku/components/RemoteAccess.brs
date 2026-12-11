sub initRemoteAccess()
    m.remoteToken = ""
    m.remoteImageKeys = {}
    m.remoteAuthOpen = false
    m.remoteAuth = m.top.findNode("remoteAuth")
    m.remoteAuth.observeField("result", "onRemoteLogin")
    registry = CreateObject("roRegistrySection", "HomeCableCensor")
    if registry.Read("remoteBase") = m.base then m.remoteToken = registry.Read("remoteToken")
    if m.base = ""
        info = CreateObject("roAppInfo")
        value = info.GetValue("home_cable_remote_url")
        if value <> invalid and value <> "" then m.base = value
    end if
    applyRemoteToken()
end sub

sub applyRemoteToken()
    for each id in ["feed", "playback", "release", "vodDetails", "progressSave", "antenna"]
        m.top.findNode(id).token = m.remoteToken
    end for
end sub

sub remoteSignIn()
    m.status.text = "Remote access is disabled in this isolated Censor Mode fork."
end sub

sub closeRemoteSignIn()
    m.remoteAuthOpen = false
    m.settingsOpen = false
    m.top.setFocus(true)
    m.poll.control = "start"
end sub

sub onRemoteUsername()
    dialog = m.top.dialog
    if dialog.buttonSelected <> 0
        dialog.close = true
        closeRemoteSignIn()
        return
    end if
    m.remoteUsername = dialog.text.Trim()
    if m.remoteUsername = "" then return
    dialog.close = true
    password = CreateObject("roSGNode", "KeyboardDialog")
    password.title = "Home Cable password"
    password.secureMode = true
    password.buttons = ["Sign in", "Cancel"]
    password.observeField("buttonSelected", "onRemotePassword")
    m.top.dialog = password
end sub

sub onRemotePassword()
    dialog = m.top.dialog
    if dialog.buttonSelected <> 0
        dialog.close = true
        closeRemoteSignIn()
        return
    end if
    payload = "username=" + m.remoteUsername.EncodeUriComponent() + "&password=" + dialog.text.EncodeUriComponent()
    dialog.text = ""
    dialog.close = true
    m.status.text = "Signing in securely…"
    m.remoteAuth.control = "stop"
    m.remoteAuth.url = m.base + "/api/roku/login"
    m.remoteAuth.formEncoded = true
    m.remoteAuth.payload = payload
    m.remoteAuth.control = "run"
end sub

sub onRemoteLogin()
    result = m.remoteAuth.result
    m.remoteAuth.payload = ""
    if result = invalid then return
    if result.token = invalid
        message = "Could not sign in. Open * Settings to try again."
        if result.error <> invalid then message = result.error
        m.status.text = message
        closeRemoteSignIn()
        return
    end if
    m.remoteToken = result.token
    registry = CreateObject("roRegistrySection", "HomeCableCensor")
    registry.Write("remoteBase", m.base)
    registry.Write("remoteToken", m.remoteToken)
    registry.Write("server", m.base)
    registry.Flush()
    applyRemoteToken()
    closeRemoteSignIn()
    refresh()
end sub

sub authorizeVideo(content as object)
    content.HttpCertificatesFile = "common:/certs/ca-bundle.crt"
    content.HttpHeaders = []
    if m.remoteToken <> "" and content.url.Left(Len(m.base) + 1) = m.base + "/" then content.HttpHeaders = ["Authorization: Bearer " + m.remoteToken]
end sub

sub authorizeImage(image as object, uri as string)
    signature = ""
    if m.remoteToken <> "" and uri.Left(Len(m.base) + 1) = m.base + "/" then signature = m.remoteToken
    key = image.id
    if m.remoteImageKeys.DoesExist(key) and m.remoteImageKeys[key] = signature then return
    agent = CreateObject("roHttpAgent")
    agent.SetCertificatesFile("common:/certs/ca-bundle.crt")
    if signature <> "" then agent.AddHeader("Authorization", "Bearer " + signature)
    image.setHttpAgent(agent)
    m.remoteImageKeys[key] = signature
end sub
