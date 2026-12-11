sub initServerConnection()
    m.discovery = m.top.findNode("discovery")
    m.discovery.observeField("result", "onDiscovery")
    m.discoveryClock = CreateObject("roTimespan")
    m.discoveryAttempted = false
    m.serverId = ""
    registry = CreateObject("roRegistrySection", "HomeCableCensor")
    if registry.Exists("serverId") then m.serverId = registry.Read("serverId")
end sub

sub findServer(force = false as boolean)
    m.status.text = "Home Cable Censor: press * and enter the fork PC address with port 8791. Automatic discovery is disabled."
end sub

sub onDiscovery()
    result = m.discovery.result
    if result = invalid or m.settingsOpen then return
    if result.server <> invalid
        connectDiscoveredServer(result.server)
    else if result.servers <> invalid
        m.discoveredServers = result.servers
        dialog = CreateObject("roSGNode", "Dialog")
        dialog.title = "Choose your Home Cable server"
        dialog.message = "We found more than one Windows server."
        labels = []
        for each server in result.servers
            labels.Push(server.name + "  /  " + server.url)
        end for
        labels.Push("Cancel")
        dialog.buttons = labels
        dialog.observeField("buttonSelected", "onServerChoice")
        m.top.dialog = dialog
    else
        m.status.text = result.error
    end if
end sub

sub onServerChoice()
    dialog = m.top.dialog
    index = dialog.buttonSelected
    dialog.close = true
    if index >= 0 and index < m.discoveredServers.Count() then connectDiscoveredServer(m.discoveredServers[index])
end sub

sub connectDiscoveredServer(server as object)
    if server.url <> m.base
        m.video.control = "stop"
        releaseVideo()
        m.slotKey = ""
        m.pendingRequestKey = ""
        guideGoNow()
        m.loadedStart = 0
    end if
    m.base = server.url
    m.serverId = server.serverId
    ' Drop a stale time window after the PC sleeps or reconnects much later.
    m.windowStart = 0
    m.loadedStart = 0
    m.focusTime = 0
    m.followNow = true
    registry = CreateObject("roRegistrySection", "HomeCableCensor")
    registry.Write("server", m.base)
    registry.Write("serverId", m.serverId)
    registry.Flush()
    m.feed.control = "stop"
    m.status.text = "Connected to " + server.name
    m.poll.control = "start"
    refresh()
end sub
