const information = document.getElementById('info')
information.innerText = `This app is using Chrome (v${versions.chrome()}), Node.js (v${versions.node()}), and Electron (v${versions.electron()})`

document.getElementById('ping').addEventListener('click', async () => {
    const response = await window.versions.ping()
    console.log(response) // prints out 'pong'
    document.getElementById('result').innerText = response
})

document.getElementById('set-title').addEventListener('click', () => {
    const title = document.getElementById('title').value
    window.api.setTitle(title)
    document.getElementById('main-title').textContent = title
})

document.getElementById('open-file').addEventListener('click', async () => {
    const filePath = await window.api.openFile()
    document.getElementById('filePath').innerText = filePath.filePath
    document.getElementById('fileContent').innerText = filePath.content  
})

window.api.onUpdateCounter((value) => {
    const counter = document.getElementById('counter')
    const oldValue = Number(counter.innerText)
    const newValue = oldValue + value
    counter.innerText = newValue.toString()
    window.api.counterValue(newValue)
})