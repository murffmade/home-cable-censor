sub initParentalControls()
    ' Unlock is deliberately never persisted: every launch begins locked.
    m.parentUnlocked = false
    m.parentInput = false
    m.parentBusy = false
    m.parentHashRequest = 0
    m.parentHash = ""
    registry = CreateObject("roRegistrySection", "HomeCableCensorParents")
    if registry.Exists("codeHash") then m.parentHash = registry.Read("codeHash")
    m.parentHashTask = m.top.findNode("parentHashTask")
    m.parentHashTask.observeField("result", "onParentalHash")
end sub

function parentalChannels(channels as object, unlocked as boolean) as object
    visible = []
    for each channel in channels
        if unlocked or (channel.mature <> true and channel.adult <> true) then visible.Push(channel)
    end for
    return visible
end function

sub parentalSettings()
    dialog = CreateObject("roSGNode", "Dialog")
    dialog.title = "Parental controls"
    if m.parentHash = ""
        dialog.message = "Mature channels stay hidden until unlocked. Create a six-button code using Up, Down, Left and Right. Each Roku has its own code."
        dialog.buttons = ["Set directional code", "Cancel"]
    else
        dialog.message = "Unlock lasts only until Home Cable closes. Mark mature channels in Channel Control on your phone or PC."
        action = "Unlock mature channels"
        if m.parentUnlocked then action = "Lock mature channels now"
        dialog.buttons = [action, "Change directional code", "Hidden channel PIN", "Cancel"]
    end if
    dialog.observeField("buttonSelected", "onParentalSetting")
    m.top.dialog = dialog
end sub

sub onParentalSetting()
    dialog = m.top.dialog
    choice = dialog.buttonSelected
    dialog.close = true
    if m.parentHash <> "" and choice = 2
        adultSettings()
        return
    end if
    if m.parentHash = ""
        if choice = 0 then beginParentalCode("new")
    else if choice = 0
        if m.parentUnlocked
            m.parentUnlocked = false
            m.adultUnlocked = false
            refresh()
        else
            beginParentalCode("unlock")
        end if
    else if choice = 1
        if m.parentUnlocked then beginParentalCode("new") else beginParentalCode("change")
    end if
    m.top.setFocus(true)
end sub

sub beginParentalCode(mode as string)
    m.parentBusy = false
    m.parentMode = mode
    m.parentCode = ""
    m.parentInput = true
    m.top.findNode("parentalPage").visible = true
    m.top.findNode("parentalEntry").text = "_  _  _  _  _  _"
    title = "Enter your directional code"
    message = "Press your six-button sequence."
    if mode = "new"
        title = "Create a directional code"
        message = "Choose six presses using Up, Down, Left and Right. You will enter them again to confirm."
    else if mode = "confirm"
        title = "Confirm your directional code"
        message = "Enter the same six buttons again."
    else if mode = "change"
        message = "Enter your current code before choosing a replacement."
    end if
    m.top.findNode("parentalTitle").text = title
    m.top.findNode("parentalMessage").text = message
    m.top.setFocus(true)
end sub

sub closeParentalCode()
    m.parentHashRequest++
    m.parentBusy = false
    m.parentHashTask.code = ""
    m.parentCode = ""
    m.parentNewHash = ""
    m.parentInput = false
    m.top.findNode("parentalPage").visible = false
    m.top.setFocus(true)
end sub

function parentalKey(key as string) as boolean
    if not m.parentInput then return false
    if key = "back"
        m.afterParentAction = ""
        closeParentalCode()
        return true
    end if
    if m.parentBusy then return true
    direction = ""
    if key = "up" then direction = "U"
    if key = "down" then direction = "D"
    if key = "left" then direction = "L"
    if key = "right" then direction = "R"
    if direction = "" then return true
    m.parentCode = m.parentCode + direction
    dots = ""
    for i = 1 to 6
        if i <= Len(m.parentCode) then dots = dots + "*  " else dots = dots + "_  "
    end for
    m.top.findNode("parentalEntry").text = dots
    if Len(m.parentCode) < 6 then return true
    m.parentBusy = true
    m.parentHashRequest++
    m.parentHashTask.control = "stop"
    m.parentHashTask.code = m.parentCode
    m.parentHashTask.request = m.parentHashRequest
    m.parentHashTask.control = "run"
    m.parentCode = ""
    return true
end function

sub onParentalHash()
    result = m.parentHashTask.result
    if m.adultHashBusy
        onAdultHash(result)
        return
    end if
    if result = invalid or not m.parentInput then return
    if result.request <> m.parentHashRequest then return
    m.parentHashTask.code = ""
    m.parentBusy = false
    hash = result.hash
    if hash = invalid or Len(hash) <> 64
        beginParentalCode(m.parentMode)
        m.top.findNode("parentalMessage").text = "Could not verify the code. Please try again."
        return
    end if
    if m.parentMode = "new"
        m.parentNewHash = hash
        beginParentalCode("confirm")
    else if m.parentMode = "confirm"
        if hash = m.parentNewHash
            registry = CreateObject("roRegistrySection", "HomeCableCensorParents")
            registry.Write("codeHash", hash)
            registry.Flush()
            m.parentHash = hash
            closeParentalCode()
            m.status.text = "Directional code saved. Mature channels unlock through Settings > Parental controls."
        else
            beginParentalCode("new")
            m.top.findNode("parentalMessage").text = "The codes did not match. Choose your six-button code again."
        end if
    else if hash = m.parentHash
        if m.parentMode = "change"
            beginParentalCode("new")
        else
            m.parentUnlocked = true
            closeParentalCode()
            refresh()
            if m.afterParentAction = "adult"
                m.afterParentAction = ""
                adultSettings()
            end if
        end if
    else
        beginParentalCode(m.parentMode)
        m.top.findNode("parentalMessage").text = "Incorrect code. Try again, or press Back to cancel."
    end if
end sub
