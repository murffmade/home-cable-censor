' Antenna rows are supplied only for this TV after the Windows server verifies
' its scanned lineup. The TV's native tuner owns antenna playback.
sub initAntenna()
    m.isRokuTV = CreateObject("roDeviceInfo").GetModelType() = "TV"
    m.antenna = m.top.findNode("antenna")
    m.antenna.observeField("result", "onAntennaResult")
    m.antennaChannel = invalid
end sub

sub confirmAntennaChannel(channel as object)
    if not m.isRokuTV then return
    m.antennaChannel = channel
    dialog = CreateObject("roSGNode", "Dialog")
    dialog.title = channel.number + " / " + channel.name
    dialog.message = "Watch this local channel using this TV's antenna player? To return, press Home and open Home Cable."
    dialog.buttons = ["Watch antenna TV", "Keep browsing"]
    dialog.observeField("buttonSelected", "onAntennaChoice")
    m.top.dialog = dialog
end sub

sub onAntennaChoice()
    dialog = m.top.dialog
    choice = dialog.buttonSelected
    dialog.close = true
    if choice <> 0 or m.antennaChannel = invalid then return
    m.playbackError = ""
    m.poll.control = "stop"
    m.watching = false
    m.video.control = "stop"
    releaseVideo()
    m.guideOpen = true
    applyView()
    m.status.text = "Opening antenna TV…"
    m.antenna.control = "stop"
    m.antenna.url = m.base + "/api/antenna/tune"
    payload = {}
    payload["itemId"] = m.antennaChannel.id
    payload["clientId"] = m.clientId
    m.antenna.payload = FormatJson(payload)
    m.antenna.control = "run"
end sub

sub onAntennaResult()
    result = m.antenna.result
    if result = invalid then return
    if result.error <> invalid
        m.playbackError = result.error
        m.status.text = result.error
        m.poll.control = "start"
        return
    end if
    m.status.text = "Antenna TV opened. Press Home and open Home Cable to return."
end sub
